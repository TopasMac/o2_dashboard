<?php

declare(strict_types=1);

namespace App\Service\Storage;

use App\Service\PropertyConfiguration\ConfigurationStore;
use Doctrine\DBAL\Connection;
use Symfony\Component\DependencyInjection\Attribute\Exclude;

/** No route or automatic caller. Release tooling must validate environment, package digest and approval. */
#[Exclude]
final class PropertyRelease
{
    public function __construct(private readonly Connection $db, private readonly PrivateObjects $objects) {}

    public function run(PropertyPackage $package, bool $apply = false): string
    {
        if (PHP_SAPI !== 'cli' || $this->db->isTransactionActive()) throw new \LogicException('Independent CLI transfer required.');
        $generation = $this->preflight($package);
        if ($generation) {
            $this->verify($package,$generation);
            return 'verified';
        }
        if (!$apply) return 'ready';

        $generation = bin2hex(random_bytes(16));
        $journal = new MediaRecovery($this->db,$this->objects);
        $staged = [];
        try {
            foreach ($package->data['variants'] as $v) {
                $key = $v['asset_id'].'-'.$generation.'-'.$v['variant'];
                $journal->stage($key,$package->bytes($v),$v['checksum']);
                $staged[$key] = $v['checksum'];
            }
            $this->db->transactional(function () use ($journal,$staged,$package,$generation) {
                if ($this->preflight($package,true)) throw new \LogicException('Concurrent pilot transfer.');
                $journal->claim($staged);
                $this->persist($package,$generation);
                if (PropertyPackage::snapshot($this->db) !== $package->data) {
                    throw new \LogicException('Metadata round trip failed.');
                }
            });
        } catch (\Throwable $e) {
            $journal->abandon(array_keys($staged));
            throw $e;
        }
        $this->verify($package,$generation);
        return 'transferred';
    }

    private function preflight(PropertyPackage $package, bool $lock = false): ?string
    {
        PropertyPackage::identity($this->db,$lock);
        $generation = $this->db->fetchOne("SELECT generation FROM media_import WHERE source_digest=? AND state='ready'",[$package->digest]);
        if ($generation) {
            if (PropertyPackage::snapshot($this->db) !== $package->data) throw new \LogicException('Destination differs from package.');
            return $generation;
        }
        foreach (['unit_layout WHERE unit_id=1','condo_configuration WHERE condo_id=3',
            'media_asset WHERE unit_id=1 OR condo_id=3','media_channel WHERE unit_id=1',"media_import WHERE state='staging'"] as $table) {
            if ($this->db->fetchOne('SELECT 1 FROM '.$table.' LIMIT 1')) throw new \LogicException('Destination requires reconciliation.');
        }
        foreach ($package->data['assets'] as $a) {
            if ($this->db->fetchOne('SELECT 1 FROM media_asset WHERE id=?',[$a['id']])) throw new \LogicException('Photo ID already exists.');
        }
        return null;
    }

    private function persist(PropertyPackage $package,string $generation): void
    {
        $data = $package->data;
        $store = new ConfigurationStore($this->db);
        $store->saveUnit(1,0,$data['unit']['layout'],$data['unit']['beds']);
        $condo = $data['condo'];
        $store->saveCondo(3,0,$condo['amenities'],$condo['amenityNotes'],$condo['coordinates']);
        $rooms = $store->unit(1)['rooms'];
        $areas = $this->db->fetchAllKeyValue('SELECT code,id FROM condo_area WHERE condo_id=3');
        $this->db->insert('media_import',['generation'=>$generation,'source_digest'=>$package->digest,'state'=>'ready']);
        foreach ($data['assets'] as $row) {
            $room = $row['room'] === null ? null : ($rooms[$row['room']] ?? throw new \LogicException('Missing room.'));
            $area = $row['area'] === null ? null : ($areas[$row['area']] ?? throw new \LogicException('Missing amenity.'));
            $this->db->insert('media_asset',['generation'=>$generation,'room_id'=>$room,'area_id'=>$area]
                + array_intersect_key($row,array_flip(explode(',',PropertyPackage::PHOTO))));
            $this->db->insert('media_event',['asset_id'=>$row['id'],'actor'=>$row['creator'],'action'=>'pilot-import']);
        }
        foreach ($data['variants'] as $v) {
            $this->db->insert('media_variant',['object_key'=>$v['asset_id'].'-'.$generation.'-'.$v['variant']]
                + array_intersect_key($v,array_flip(explode(',',PropertyPackage::VARIANT))));
        }
        foreach ($data['descriptions'] as $key=>[$en,$es]) {
            [$type,$code] = explode('/',$key,2);
            $target = $type==='unit' ? ['room_id'=>$rooms[$code]] : ['area_id'=>$areas[$code]];
            $this->db->insert('media_description',$target+['description'=>$en,'description_es'=>$es]);
        }
        $library = new MediaLibrary($this->db,$this->objects);
        foreach ($data['channels'] as $row) {
            $library->select(1,$row['channel'],$row['asset_id'],$row['position'],(bool)$row['is_main']);
        }
    }

    private function verify(PropertyPackage $package,string $generation): void
    {
        $actual = $this->db->fetchAllKeyValue('SELECT v.object_key,v.checksum FROM media_variant v JOIN media_asset a ON a.id=v.asset_id
            WHERE a.generation=?',[$generation]);
        if (count($actual)!==60) throw new \RuntimeException('Wrong file count.');
        foreach ($package->data['variants'] as $v) {
            $key = $v['asset_id'].'-'.$generation.'-'.$v['variant'];
            if (($actual[$key] ?? null)!==$v['checksum'] || $this->objects->read($key,$v['checksum'])!==$package->bytes($v)) {
                throw new \RuntimeException('Destination bytes differ from the reviewed package.');
            }
        }
    }
}

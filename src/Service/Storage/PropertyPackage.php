<?php

declare(strict_types=1);

namespace App\Service\Storage;

use App\Service\PropertyConfiguration\ConfigurationStore;
use Doctrine\DBAL\Connection;
use Symfony\Component\DependencyInjection\Attribute\Exclude;
use ZipArchive;

/** One private, reviewed pilot. No S3 credentials, URLs, legacy unit rows or access fields. */
#[Exclude]
final class PropertyPackage
{
    public const PHOTO = 'id,unit_id,condo_id,state,creator,created_at,original_name,original_hash,position,cover,tour_position,tour_cover,division,caption,caption_es,alt,alt_es,labels,recommendation';
    public const VARIANT = 'asset_id,variant,checksum,byte_size,mime,width,height';
    public const CHANNEL = 'unit_id,channel,asset_id,position,is_main';

    private function __construct(private ZipArchive $zip, public readonly array $data, public readonly string $digest) {}

    public static function identity(Connection $db, bool $lock = false): void
    {
        $row = $db->fetchAssociative("SELECT u.unit_name,c.condo_name FROM unit u JOIN condo c ON c.id=u.condo_id
            WHERE u.id=1 AND c.id=3 AND u.date_ended IS NULL AND u.status='Active'".($lock ? ' FOR UPDATE' : ''));
        if (!$row || $row['unit_name'] !== '5aLia_13' || $row['condo_name'] !== '5aLia') {
            throw new \LogicException('Pilot identity mismatch.');
        }
    }

    public static function snapshot(Connection $db): array
    {
        self::identity($db);
        $store = new ConfigurationStore($db);
        $unit = $store->unit(1);
        $condo = $store->condo(3);
        if (!$unit || !$condo || $unit['state'] !== 'configured') throw new \LogicException('Missing pilot configuration.');
        $rooms = array_flip($unit['rooms']);
        $areas = $db->fetchAllKeyValue('SELECT id,code FROM condo_area WHERE condo_id=3');
        unset($unit['rooms'],$unit['revision'],$condo['revision']);
        ksort($unit['beds']);
        ksort($condo['amenities']);
        ksort($condo['amenityNotes']);
        $assets = $db->fetchAllAssociative('SELECT '.self::PHOTO.",room_id,area_id FROM media_asset
            WHERE (unit_id=1 OR condo_id=3) AND state<>'deleted' ORDER BY id");
        foreach ($assets as &$row) {
            $row['room'] = $row['room_id'] === null ? null : ($rooms[$row['room_id']] ?? throw new \LogicException('Unmapped room.'));
            $row['area'] = $row['area_id'] === null ? null : ($areas[$row['area_id']] ?? throw new \LogicException('Unmapped amenity.'));
            unset($row['room_id'],$row['area_id']);
        }
        unset($row);
        $descriptions = [];
        foreach ($db->fetchAllAssociative('SELECT room_id,area_id,description,description_es FROM media_description
            WHERE room_id IN (SELECT id FROM unit_room WHERE unit_id=1 AND active=1)
            OR area_id IN (SELECT id FROM condo_area WHERE condo_id=3)') as $row) {
            $key = $row['room_id'] ? 'unit/'.$rooms[$row['room_id']] : 'condo/'.$areas[$row['area_id']];
            $descriptions[$key] = [$row['description'],$row['description_es']];
        }
        ksort($descriptions);
        $variants = $db->fetchAllAssociative('SELECT '.self::VARIANT." FROM media_variant WHERE asset_id IN
            (SELECT id FROM media_asset WHERE (unit_id=1 OR condo_id=3) AND state<>'deleted') ORDER BY asset_id,variant");
        $channels = $db->fetchAllAssociative('SELECT '.self::CHANNEL.' FROM media_channel WHERE unit_id=1 ORDER BY channel,position');
        return ['version'=>1,'unitId'=>1,'unitName'=>'5aLia_13','condoId'=>3,'condoName'=>'5aLia']
            + compact('unit','condo','assets','descriptions','variants','channels');
    }

    public static function prepare(Connection $db, Connection $localImages, string $path): self
    {
        $data = self::snapshot($db);
        $zip = new ZipArchive();
        if ($zip->open($path,ZipArchive::CREATE|ZipArchive::EXCL)!==true) throw new \RuntimeException('New private file required.');
        try {
            $zip->addFromString('manifest.json',json_encode($data,JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE));
            foreach ($data['variants'] as $v) {
                $bytes = $localImages->fetchOne('SELECT bytes FROM objects WHERE file_id=? AND variant=?',[$v['asset_id'],$v['variant']]);
                self::validate($v,$bytes);
                $zip->addFromString(self::name($v),$bytes);
            }
        } finally {
            if (!$zip->close()) throw new \RuntimeException('Cannot close package.');
        }
        return self::open($path,hash_file('sha256',$path));
    }

    private static function name(array $v): string
    {
        return 'files/'.$v['asset_id'].'/'.$v['variant'];
    }

    private static function validate(array $v, mixed $bytes): void
    {
        if (!is_string($bytes) || strlen($bytes)!==$v['byte_size'] || !hash_equals($v['checksum'],hash('sha256',$bytes))
            || !($info = @getimagesizefromstring($bytes)) || [$info[0],$info[1],$info['mime']]!==[$v['width'],$v['height'],$v['mime']]) {
            throw new \LogicException('Missing or mismatched local image. Stop and reconcile source copies.');
        }
    }

    public function bytes(array $v): string
    {
        $bytes = $this->zip->getFromName(self::name($v),20971521);
        self::validate($v,$bytes);
        return $bytes;
    }

    public static function open(string $path, string $expectedSha): self
    {
        if (!is_file($path) || is_link($path) || !hash_equals($expectedSha,hash_file('sha256',$path))) {
            throw new \LogicException('Package checksum mismatch.');
        }
        $zip = new ZipArchive();
        if ($zip->open($path,ZipArchive::CHECKCONS|ZipArchive::RDONLY)!==true || $zip->numFiles!==61) throw new \LogicException('Invalid package.');
        $json = $zip->getFromName('manifest.json',1048576);
        $data = json_decode($json,true,32,JSON_THROW_ON_ERROR);
        if ([$data['version'],$data['unitId'],$data['unitName'],$data['condoId'],$data['condoName']]!==[1,1,'5aLia_13',3,'5aLia']
            || count($data['assets'])!==20 || count($data['variants'])!==60 || count($data['descriptions'])!==9) {
            throw new \LogicException('Review changed pilot scope.');
        }
        $package = new self($zip,$data,hash('sha256',$json));
        $expected = [];
        $units = 0;
        foreach ($data['assets'] as $a) {
            if (!preg_match('/^[a-f0-9]{32}$/D',$a['id']) || $a['state']!=='ready' || isset($expected[$a['id']])
                || !in_array([$a['unit_id'],$a['condo_id']],[[1,null],[null,3]],true)) throw new \LogicException('Unexpected photo owner or ID.');
            $units += (int)$a['unit_id'];
            $expected[$a['id']] = ['original'=>$a['original_hash'],'preview'=>true,'thumbnail'=>true];
        }
        if ($units!==13) throw new \LogicException('Expected 13 unit photos.');
        foreach ($data['channels'] as $c) {
            if ($c['unit_id']!==1 || !isset($expected[$c['asset_id']])) throw new \LogicException('Unexpected channel.');
        }
        foreach ($data['variants'] as $v) {
            $check = $expected[$v['asset_id']][$v['variant']] ?? false;
            if (!$check || ($check!==true && $check!==$v['checksum'])) throw new \LogicException('Invalid variant set.');
            unset($expected[$v['asset_id']][$v['variant']]);
            $package->bytes($v);
        }
        return $package;
    }
}

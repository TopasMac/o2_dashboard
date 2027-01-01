<?php

declare(strict_types=1);

namespace App\Service\Storage;

use Doctrine\DBAL\Connection;
use Symfony\Component\DependencyInjection\Attribute\When;

/** Explicit single-library transfer. No route, automatic migration or background trigger. */
#[When(env: 'dev')]
final class PilotPhotoTransfer
{
    public function __construct(private readonly Connection $db, private readonly PrivateObjects $objects) {}

    public function migrateDevelopment(Connection $source): array
    {
        if (PHP_SAPI !== 'cli' || ($_SERVER['APP_ENV'] ?? null) !== 'dev' || !$this->objects instanceof DevelopmentS3) {
            throw new \LogicException('Development CLI only.');
        }
        (new \App\Service\PropertyConfiguration\LocalConfiguration($this->db,
            new \App\Service\PropertyConfiguration\ConfigurationStore($this->db)))->checkTarget();
        if ($source->fetchOne('SELECT COUNT(*) FROM photos') !== 20 || $source->fetchOne('SELECT COUNT(*) FROM objects') !== 60
            || $source->fetchOne("SELECT COUNT(*) FROM photos WHERE owner_type='unit' AND owner_id=1") !== 13
            || $source->fetchOne("SELECT COUNT(*) FROM photos WHERE owner_type='condo' AND owner_id=3") !== 7
            || !$this->db->fetchOne("SELECT 1 FROM unit u JOIN condo c ON c.id=u.condo_id
                WHERE u.id=1 AND c.id=3 AND u.unit_name='5aLia_13' AND c.condo_name='5aLia'")) {
            throw new \LogicException('Pilot scope changed. Verify owners and counts.');
        }
        return $this->transfer($source);
    }

    public function copy(Connection $source): array
    {
        $target = $this->db->getParams();
        if (($target['host'] ?? '') !== '127.0.0.1' || !empty($target['unix_socket'])
            || ($target['user'] ?? '') !== 'fixture' || $this->db->fetchOne('SELECT DATABASE()') !== 'unit_fixture'
            || !$source->getDatabasePlatform() instanceof \Doctrine\DBAL\Platforms\SqlitePlatform
            || $this->db->isTransactionActive()) {
            throw new \LogicException('Expected a private SQLite snapshot and disposable MySQL fixture.');
        }
        // Version 17 adds the patio room type to newly created test libraries.
        return $this->transfer($source, [16, 17]);
    }

    private function transfer(Connection $source, array $versions = [16]): array
    {
        return $source->transactional(function () use ($source, $versions) {
            if (!in_array((int)$source->fetchOne('PRAGMA user_version'), $versions, true) || $source->fetchAllAssociative('PRAGMA foreign_key_check')
                || $source->fetchOne('SELECT 1 FROM photo_adjustments LIMIT 1')) {
                throw new \LogicException('Review the pilot schema, relationships and legacy adjustments first.');
            }
            $assets = self::assets($source);
            $variants = $source->fetchAllAssociative('SELECT file_id,variant,checksum,mime,width,height,size FROM objects ORDER BY file_id,variant');
            $descriptions = $source->fetchAllAssociative('SELECT * FROM area_descriptions ORDER BY rowid');
            $channels = $source->fetchAllAssociative('SELECT * FROM picture_channels ORDER BY rowid');
            $events = $source->fetchAllAssociative('SELECT * FROM file_events ORDER BY rowid');
            $rooms = $source->fetchAllAssociativeIndexed('SELECT id,unit_id,type,sequence,active FROM unit_room ORDER BY id');
            $digest = hash('sha256', serialize([$assets,$variants,$descriptions,$channels,$events,$rooms]));
            $batch = $this->db->fetchAssociative('SELECT * FROM media_import WHERE source_digest=?', [$digest]);
            if ($batch && $batch['state'] === 'ready') {
                return $this->verify($batch['generation'], $variants) + ['copied'=>false];
            }
            if (!$batch && $this->db->fetchOne('SELECT 1 FROM media_import LIMIT 1')) {
                throw new \LogicException('Destination already contains a different snapshot.');
            }
            $generation = $batch['generation'] ?? bin2hex(random_bytes(16));
            if (!$batch) {
                $this->db->insert('media_import', ['generation'=>$generation,'source_digest'=>$digest,'state'=>'staging']);
            }
            $hashes = [];
            foreach ($variants as $row) {
                $id = $row['file_id'];
                $variant = $row['variant'];
                $bytes = $source->fetchOne('SELECT bytes FROM objects WHERE file_id=? AND variant=?', [$id,$variant]);
                $info = @getimagesizefromstring($bytes);
                if (!hash_equals($row['checksum'], hash('sha256', $bytes)) || strlen($bytes) !== $row['size']
                    || !$info || [$info['mime'],$info[0],$info[1]] !== [$row['mime'],$row['width'],$row['height']]) {
                    throw new \RuntimeException('Invalid source image or metadata.');
                }
                $this->objects->put("$id-$generation-$variant", $bytes);
                $hashes[$id][$variant] = $row['checksum'];
            }
            $this->db->transactional(function () use ($assets,$variants,$descriptions,$channels,$events,$rooms,$hashes,$generation) {
                if ($this->db->fetchOne('SELECT state FROM media_import WHERE generation=? FOR UPDATE', [$generation]) !== 'staging') {
                    throw new \LogicException('Import already completed.');
                }
                $map = new MediaMapping($this->db);
                foreach ($assets as $p) {
                    $id = $p['id'];
                    if (array_keys($hashes[$id] ?? []) !== ['original','preview','thumbnail']) {
                        throw new \LogicException('Expected three variants per photo.');
                    }
                    $this->db->insert('media_asset', $map->assetRow($p, $rooms, $generation, $hashes[$id]['original']));
                }
                foreach ($variants as $row) {
                    $id = $row['file_id'];
                    $key = $id.'-'.$generation.'-'.$row['variant'];
                    $this->db->insert('media_variant', ['asset_id'=>$id,'object_key'=>$key,'byte_size'=>$row['size']]
                        + array_diff_key($row, ['file_id'=>1,'size'=>1]));
                }
                foreach ($descriptions as $row) {
                    $column = $row['owner_type'] === 'unit' ? 'room_id' : 'area_id';
                    $this->db->insert('media_description', [
                        $column=>$map->assignment($row['owner_type'], $row['owner_id'], $row['area_key'], $rooms),
                        'description'=>$row['description'],'description_es'=>$row['description_es'],
                    ]);
                }
                $library = new MediaLibrary($this->db, $this->objects);
                foreach ($channels as $row) {
                    $library->select($row['unit_id'], $row['channel'], $row['file_id'], $row['position'], (bool)$row['main']);
                }
                foreach ($events as $row) {
                    $this->db->insert('media_event', ['asset_id'=>$row['file_id'],'actor'=>$row['actor'],
                        'action'=>$row['action'],'created_at'=>$row['created']]);
                }
                $this->db->update('media_import', ['state'=>'ready'], ['generation'=>$generation]);
            });
            return $this->verify($generation, $variants) + ['copied'=>true];
        });
    }

    public static function assets(Connection $source): array
    {
        return $source->fetchAllAssociative("SELECT p.*, f.created, f.creator, n.filename, r.room_id,
                t.position AS tour_position, COALESCE(t.cover,0) AS tour_cover,
                COALESCE(es.caption_es,'') AS caption_es, COALESCE(es.alt_es,'') AS alt_es, g.recommendation
                FROM photos p JOIN files f ON f.id=p.id
                LEFT JOIN photo_upload_names n ON n.photo_id=p.id LEFT JOIN photo_room r ON r.photo_id=p.id
                LEFT JOIN tour_photo t ON t.photo_id=p.id LEFT JOIN photo_translations es ON es.photo_id=p.id
                LEFT JOIN photo_guide g ON g.photo_id=p.id ORDER BY p.id");
    }

    private function verify(string $generation, array $variants): array
    {
        $expected = [];
        foreach ($variants as $row) $expected[$row['file_id'].'-'.$generation.'-'.$row['variant']] = $row['checksum'];
        $stored = $this->db->fetchAllKeyValue('SELECT v.object_key,v.checksum FROM media_variant v
            JOIN media_asset a ON v.asset_id=a.id WHERE a.generation=?', [$generation]);
        if ($stored != $expected) throw new \RuntimeException('Stored manifest differs from the snapshot.');
        foreach ($stored as $key=>$hash) $this->objects->read($key, $hash);
        return ['verified'=>count($stored)];
    }
}

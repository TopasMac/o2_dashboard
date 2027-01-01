<?php

declare(strict_types=1);

namespace App\Service\Storage;

use App\Service\PropertyPhotos\CondoAmenities;
use Doctrine\DBAL\Connection;
use Symfony\Component\DependencyInjection\Attribute\Exclude;
use Symfony\Component\HttpKernel\Exception\{ConflictHttpException,ServiceUnavailableHttpException};

/** MySQL is authoritative. Production editing tables are connection-local. */
#[Exclude]
final class DashboardMedia
{
    private string $generation;
    private array $sources = [];
    private string $ownerFilter = '';

    /** Only integer IDs from the current unit/condo relationship enter these internal queries. */
    public function scope(array $units, array $condos): void
    {
        $ids = static fn (array $list) => implode(',',array_map('intval',$list)) ?: '0';
        $this->ownerFilter = ' AND (unit_id IN ('.$ids($units).') OR condo_id IN ('.$ids($condos).'))';
    }

    private array $pending = [];

    public function stage(string $id, string $variant, string $bytes): string
    {
        if (!$this->native) return $bytes;
        $file = tmpfile();
        if (!$file || fwrite($file,$bytes) !== strlen($bytes)) throw new \RuntimeException('Cannot stage private upload.');
        $this->pending[$id][$variant] = $file;
        return '';
    }

    private function bytes(string $id, array $object): string
    {
        if (!$this->native) return $object['bytes'];
        $file = $this->pending[$id][$object['variant']];
        rewind($file);
        $bytes = stream_get_contents($file);
        if (!is_string($bytes) || !hash_equals($object['checksum'],hash('sha256',$bytes))) {
            throw new \RuntimeException('Invalid staged bytes.');
        }
        return $bytes;
    }

    private int $revision;

    public function __construct(private readonly Connection $db, private ?PrivateObjects $objects = null, private readonly bool $native = false) {}

    private function storage(): PrivateObjects
    {
        try {
            return $this->objects ??= DevelopmentSession::open();
        } catch (\Throwable) {
            throw new ServiceUnavailableHttpException(null, 'Private media session unavailable.');
        }
    }

    public function contents(string $id, string $variant): ?array
    {
        $row = $this->db->fetchAssociative("SELECT v.object_key,v.mime,v.checksum FROM media_variant v
            JOIN media_asset a ON a.id=v.asset_id WHERE a.generation=? AND a.state<>'deleted' AND a.id=? AND v.variant=?",
            [$this->sources[$id] ?? $this->generation,$id,$variant]);
        if (!$row) return null;
        $key = $id.'-'.($this->sources[$id] ?? $this->generation).'-'.$variant;
        if ($key !== $row['object_key']) throw new \RuntimeException('Unexpected media object identity.');
        try {
            $bytes = $this->storage()->read($key, $row['checksum']);
        } catch (\Throwable) {
            throw new ServiceUnavailableHttpException(null, 'Could not verify the private media object.');
        }
        return ['bytes'=>$bytes,'mime'=>$row['mime'],'checksum'=>$row['checksum']];
    }

    public function refresh(Connection $cache, ?string $expected = null): void
    {
        $cache->transactional(function () use ($cache,$expected) {
            $this->db->transactional(function () use ($cache,$expected) {
                $batch = $this->native
                    ? $this->db->fetchAssociative("SELECT generation,revision FROM media_import WHERE state='ready' AND source_digest=?",
                        [hash('sha256','hausin/dashboard/v1')]) ?: ['generation'=>bin2hex(random_bytes(16)),'revision'=>0]
                    : $this->db->fetchAssociative("SELECT generation,revision FROM media_import WHERE state='ready' AND generation=?",[$expected ?? $this->db->fetchOne("SELECT generation FROM media_import WHERE state='ready' LIMIT 1")]);
                if (!$batch || ($expected !== null && $batch['generation'] !== $expected)) {
                    throw new \RuntimeException('Development photo library does not match this database.');
                }
                $this->generation = $batch['generation'];
                $this->revision = (int)$batch['revision'];
                if (!$this->native) $cache->executeStatement('CREATE TABLE IF NOT EXISTS media_cursor (generation TEXT PRIMARY KEY, revision INTEGER NOT NULL)');
                $local = $cache->fetchAssociative('SELECT * FROM media_cursor');
                if ($local && ($local['generation'] !== $this->generation || $local['revision'] > $this->revision)) {
                    throw new \RuntimeException('Review media database restore before continuing.');
                }
                if ($local && $local['revision'] === $this->revision) return;
                $this->hydrate($cache);
                $cache->executeStatement('REPLACE INTO media_cursor VALUES (?,?)', [$this->generation,$this->revision]);
            });
        });
    }

    private function hydrate(Connection $cache): void
    {
        foreach (['photo_guide','photo_upload_names','photo_translations','picture_channels','photo_room','tour_photo',
            'area_descriptions','file_events','photos','objects','files'] as $table) {
            $cache->executeStatement("DELETE FROM $table");
        }
        $local = [];
        foreach ($cache->fetchAllAssociative('SELECT * FROM unit_room WHERE active=1') as $r) {
            $local[$r['unit_id']][$r['type']][$r['sequence']] = $r['id'];
        }
        $rooms = [];
        foreach ($this->db->fetchAllAssociative('SELECT * FROM unit_room WHERE active=1') as $r) {
            $rooms[$r['id']] = $local[$r['unit_id']][$r['room_type']][$r['room_number']] ?? null;
        }
        $filter = $this->native ? $this->ownerFilter : ' AND generation=?';
        $params = $this->native ? [] : [$this->generation];
        foreach ($this->db->fetchAllAssociative("SELECT * FROM media_asset WHERE state<>'deleted'".$filter, $params) as $p) {
            $this->sources[$p['id']] = $p['generation'];
            $id = $p['id'];
            $cache->insert('files', ['id'=>$id,'purpose'=>'property-photo','creator'=>$p['creator'],'created'=>$p['created_at']]);
            $cache->insert('photos', ['id'=>$id,'owner_type'=>$p['unit_id'] ? 'unit' : 'condo','owner_id'=>$p['unit_id'] ?? $p['condo_id'],
                'archived'=>(int)($p['state']==='archived')] + array_intersect_key($p, array_flip(['position','cover','division','caption','alt','labels'])));
            if ($p['room_id']) {
                $room = $rooms[$p['room_id']] ?? throw new \RuntimeException('Unmapped media room.');
                $cache->insert('photo_room', ['photo_id'=>$id,'room_id'=>$room]);
            }
            if ($p['original_name'] !== null) $cache->insert('photo_upload_names', ['photo_id'=>$id,'filename'=>$p['original_name']]);
            if ($p['recommendation'] !== null) $cache->insert('photo_guide', ['photo_id'=>$id,'recommendation'=>$p['recommendation']]);
            if ($p['tour_position'] !== null) $cache->insert('tour_photo', ['photo_id'=>$id,'position'=>$p['tour_position'],'cover'=>$p['tour_cover']]);
            $cache->insert('photo_translations', ['photo_id'=>$id,'caption_es'=>$p['caption_es'],'alt_es'=>$p['alt_es']]);
        }
        foreach ($this->db->fetchAllAssociative("SELECT asset_id AS file_id,variant,mime,checksum,byte_size AS size,width,height
            FROM media_variant JOIN media_asset ON id=asset_id WHERE state<>'deleted'".$filter, $params) as $row) {
            $cache->insert('objects', $row + ['bytes'=>'']);
        }
        foreach ($this->db->fetchAllAssociative('SELECT d.*,r.unit_id,a.condo_id,a.code FROM media_description d
            LEFT JOIN unit_room r ON r.id=d.room_id LEFT JOIN condo_area a ON a.id=d.area_id') as $row) {
            $key = $row['room_id'] ? ($rooms[$row['room_id']] ?? null) : CondoAmenities::NAMES[$row['code']];
            if ($key === null || ($this->native && $row['area_id'] &&
                !$cache->fetchOne('SELECT 1 FROM condo_amenities WHERE condo_id=?',[$row['condo_id']]))) continue;
            $cache->insert('area_descriptions', ['owner_type'=>$row['room_id'] ? 'unit' : 'condo','owner_id'=>$row['unit_id'] ?? $row['condo_id'],
                'area_key'=>$key,'description'=>$row['description'],'description_es'=>$row['description_es']]);
        }
        foreach ($this->db->fetchAllAssociative('SELECT unit_id,channel,asset_id AS file_id,position,is_main AS main FROM media_channel') as $row) {
            $cache->insert('picture_channels', $row);
        }
        foreach ($this->db->fetchAllAssociative("SELECT e.id AS rowid,e.asset_id AS file_id,e.actor,e.action,e.created_at AS created
            FROM media_event e JOIN media_asset a ON a.id=e.asset_id WHERE a.state<>'deleted'".$this->ownerFilter." ORDER BY e.id") as $row) {
            $cache->insert('file_events', $row);
        }
    }

    private function snapshot(Connection $cache): array
    {
        $channels = [];
        foreach ($cache->fetchAllAssociative('SELECT * FROM picture_channels ORDER BY file_id') as $row) {
            $channels[$row['unit_id'].'/'.$row['channel']][] = $row;
        }
        return [
            'assets'=>array_column(PilotPhotoTransfer::assets($cache), null, 'id'),
            'channels'=>$channels,
            'areas'=>$cache->fetchAllAssociativeIndexed($this->native
                ? "SELECT CONCAT(owner_type,'/',owner_id,'/',area_key) AS ref,d.* FROM area_descriptions d"
                : 'SELECT owner_type||"/"||owner_id||"/"||area_key AS ref,* FROM area_descriptions'),
            'last'=>(int)$cache->fetchOne('SELECT MAX(rowid) FROM file_events'),
        ];
    }

    public function write(Connection $cache, callable $operation, ?callable $beforeCommit = null, bool $commitUnchanged = false): mixed
    {
        if ($cache->isTransactionActive() && $beforeCommit) throw new \LogicException('Commit hooks require the outer media write.');
        if ($cache->isTransactionActive()) return $operation($cache);
        if ($this->db->isTransactionActive()) throw new \LogicException('Media writes require an independent transaction.');
        $staged = $deleted = [];
        $committed = false;
        try {
            $result = $cache->transactional(function () use ($cache,$operation,$beforeCommit,$commitUnchanged,&$staged,&$deleted,&$committed) {
                $cache->executeStatement('UPDATE media_cursor SET revision=revision WHERE 0');
                if ($cache->fetchOne('SELECT revision FROM media_cursor') !== $this->revision) throw new ConflictHttpException('Reload the gallery.');
                $before = $this->snapshot($cache);
                $result = $operation($cache);
                $after = $this->snapshot($cache);
                if ($before === $after && !$commitUnchanged) return $result;
                foreach (array_diff_key($after['assets'], $before['assets']) as $id=>$asset) {
                    foreach ($cache->fetchAllAssociative('SELECT * FROM objects WHERE file_id=?', [$id]) as $object) {
                        $key = $id.'-'.$this->generation.'-'.$object['variant'];
                        (new MediaRecovery($this->db,$this->storage()))->stage($key,$this->bytes($id,$object),$object['checksum']);
                        $staged[$key] = $object['checksum'];
                    }
                    $cache->update('objects', ['bytes'=>''], ['file_id'=>$id]);
                }
                $this->db->transactional(function () use ($cache,$before,$after,&$deleted,$staged,$beforeCommit) {
                    // Write linked configuration on the same primary transaction as the media changes.
                    if ($beforeCommit) $beforeCommit();
                    if ($staged) (new MediaRecovery($this->db,$this->storage()))->claim($staged);
                    if ($this->native && $this->revision === 0) {
                        try {
                            $this->db->insert('media_import',['generation'=>$this->generation,'revision'=>1,
                                'state'=>'ready','source_digest'=>hash('sha256','hausin/dashboard/v1')]);
                        } catch (\Doctrine\DBAL\Exception\UniqueConstraintViolationException) {
                            throw new ConflictHttpException('Reload the new gallery.');
                        }
                        $deleted = $this->persist($cache,$before,$after);
                        return;
                    }
                    $changed = $this->db->executeStatement('UPDATE media_import SET revision=revision+1 WHERE generation=? AND revision=?',
                        [$this->generation,$this->revision]);
                    if (!$changed) throw new ConflictHttpException('Media changed. Reload the gallery.');
                    $deleted = $this->persist($cache, $before, $after);
                });
                $committed = true;
                ++$this->revision;
                $cache->update('media_cursor', ['revision'=>$this->revision], ['generation'=>$this->generation]);
                return $result;
            });
        } catch (\Throwable $error) {
            if (!$committed && $staged) {
                (new MediaRecovery($this->db,$this->storage()))->abandon(array_keys($staged));
            }
            if ($error instanceof \Aws\Exception\AwsException) throw new ServiceUnavailableHttpException(null, 'Media upload unavailable.');
            throw $error;
        } finally {
            $this->pending = [];
        }
        foreach ($deleted as $id) {
            try {
                (new MediaLibrary($this->db, $this->storage()))->cleanup($id);
            } catch (\Throwable) {
                error_log('Pending private media cleanup for '.$id);
            }
        }
        return $result;
    }

    private function persist(Connection $cache, array $before, array $after): array
    {
        $map = new MediaMapping($this->db);
        $rooms = $cache->fetchAllAssociativeIndexed('SELECT id,unit_id,type,sequence,active FROM unit_room');
        $events = $cache->fetchAllAssociative('SELECT * FROM file_events WHERE rowid>? ORDER BY rowid', [$before['last']]);
        $deleted = array_keys(array_diff_key($before['assets'],$after['assets']));
        foreach ($deleted as $id) {
            $this->db->executeStatement("UPDATE media_asset SET state='deleted',revision=revision+1,
                original_name=NULL,room_id=NULL,area_id=NULL,cover=0,tour_cover=0,division='',caption='',caption_es='',
                alt='',alt_es='',labels='[]',recommendation=NULL WHERE id=? AND generation=?", [$id,$this->sources[$id] ?? $this->generation]);
            $this->db->insert('media_cleanup', ['asset_id'=>$id]);
        }
        foreach ($after['assets'] as $id=>$asset) {
            if ($asset === ($before['assets'][$id] ?? null)) continue;
            $variants = $cache->fetchAllAssociativeIndexed('SELECT variant,checksum,mime,width,height,size FROM objects WHERE file_id=? ORDER BY variant', [$id]);
            if (array_keys($variants) !== ['original','preview','thumbnail']) throw new \LogicException('Incomplete media variants.');
            $row = $map->assetRow($asset, $rooms, $this->sources[$id] ?? $this->generation, $variants['original']['checksum']);
            if (isset($before['assets'][$id])) {
                $revision = $this->db->fetchOne('SELECT revision FROM media_asset WHERE id=? AND generation=? FOR UPDATE', [$id,$this->sources[$id] ?? $this->generation]);
                if (!$revision) throw new ConflictHttpException('Reload the gallery.');
                $this->db->update('media_asset', $row + ['revision'=>$revision+1], ['id'=>$id]);
            } else {
                $this->db->insert('media_asset', $row);
                foreach ($variants as $variant=>$v) {
                    $size = $v['size'];
                    unset($v['size']);
                    $this->db->insert('media_variant', $v + ['asset_id'=>$id,'variant'=>$variant,'byte_size'=>$size,
                        'object_key'=>$id.'-'.$this->generation.'-'.$variant]);
                }
            }
        }
        foreach ($after['areas'] as $key=>$area) {
            if ($area === ($before['areas'][$key] ?? null)) continue;
            $column = $area['owner_type'] === 'unit' ? 'room_id' : 'area_id';
            $target = $map->assignment($area['owner_type'],$area['owner_id'],$area['area_key'],$rooms);
            $this->db->executeStatement("INSERT INTO media_description ($column,description,description_es) VALUES (?,?,?)
                ON DUPLICATE KEY UPDATE description=?, description_es=?", [$target,$area['description'],$area['description_es'],
                    $area['description'],$area['description_es']]);
        }
        foreach ($before['channels'] + $after['channels'] as $group=>$members) {
            if (($before['channels'][$group] ?? []) === ($after['channels'][$group] ?? [])) continue;
            $this->db->delete('media_channel', ['unit_id'=>$members[0]['unit_id'],'channel'=>$members[0]['channel']]);
            $old = array_column($before['channels'][$group] ?? [], null, 'file_id');
            foreach ($after['channels'][$group] ?? [] as $member) {
                $id = $member['file_id'];
                if (!isset($old[$id]) && !$this->db->fetchOne("SELECT 1 FROM unit u JOIN media_asset a
                    ON a.unit_id=u.id OR a.condo_id=u.condo_id WHERE u.id=? AND a.id=? AND a.state='ready' FOR SHARE", [$member['unit_id'],$id])) {
                    throw new ConflictHttpException('Photo ownership changed. Reload the gallery.');
                }
                $this->db->insert('media_channel', ['unit_id'=>$member['unit_id'],'channel'=>$member['channel'],
                    'asset_id'=>$id,'position'=>$member['position'],'is_main'=>$member['main']]);
            }
        }
        foreach ($events as $row) {
            $this->db->insert('media_event', ['asset_id'=>$row['file_id'],'actor'=>$row['actor'],'action'=>$row['action'],'created_at'=>$row['created']]);
        }
        return $deleted;
    }
}

<?php

declare(strict_types=1);

namespace App\Service\PropertyPhotos;

use App\Service\PropertyConfiguration\ConfigurationStore;
use App\Service\Storage\PrivateFiles;
use Doctrine\DBAL\Connection;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpKernel\Exception\{AccessDeniedHttpException, BadRequestHttpException, ConflictHttpException};

final class PropertyBackup
{
    private const DETAILS = [
        'photo_room'=>['room_id'], 'tour_photo'=>['position','cover'],
        'photo_translations'=>['caption_es','alt_es'], 'photo_upload_names'=>['filename'],
        'photo_guide'=>['recommendation'], 'photo_adjustments'=>['settings'],
    ];

    public function __construct(private PrivateFiles $files, private Connection $db, private BackupArchive $archive,
        private SharedGallery $shared, #[Autowire('%kernel.environment%')] private string $environment) {}

    private function scopes(string $type, int $id, ?int $condo): array
    {
        return $type === 'condo' ? ["condo-$id","quiet-hours-$id"] :
            ["unit-$id","listing-$id","pricing-$id","hausin-$id","cover-$id","checklist:$id",
             "arrival-times-$id","arrival-copy-$id-".($condo ?: 'standalone')];
    }

    private function drafts(array $scopes, bool $lock = false): array
    {
        $suffix = $lock && $this->db->getDatabasePlatform()->getName() === 'mysql' ? ' FOR UPDATE' : '';
        $result = [];
        foreach ($scopes as $key) {
            $result[$key] = $this->db->fetchAssociative('SELECT revision,payload FROM airbnb_listing_draft WHERE scope_key=?'.$suffix, [$key]) ?: null;
        }
        return $result;
    }

    private function state(string $type, int $id, ?int $condo): array
    {
        if ($this->files->previewOnly) throw new AccessDeniedHttpException();
        $cache = $this->files->db;
        $unit = $type === 'unit';
        $photos = $cache->fetchAllAssociative('SELECT p.id,p.position,p.cover,p.archived,p.division,p.caption,p.alt,p.labels,o.checksum
            FROM photos p LEFT JOIN objects o ON o.file_id=p.id AND o.variant=? WHERE p.owner_type=? AND p.owner_id=? ORDER BY p.id',
            ['original',$type,$id]);
        $details = [];
        foreach (self::DETAILS as $table=>$columns) {
            $details[$table] = $cache->fetchAllAssociativeIndexed('SELECT photo_id,'.implode(',', $columns).
                " FROM $table WHERE photo_id IN (SELECT id FROM photos WHERE owner_type=? AND owner_id=?)", [$type,$id]);
        }
        foreach ($photos as &$photo) {
            foreach ($details as $table=>$rows) $photo['details'][$table] = $rows[$photo['id']] ?? null;
        }
        unset($photo);
        if ($unit) {
            $source = $this->db->fetchAssociative('SELECT type,baths,pax FROM unit WHERE id=?', [$id]);
            $view = (new RoomPlan($this->files))->read($id, $source ?: []);
            $config = ['revision'=>$view['revision'],'layout'=>$view['configuration']['layout'],'rooms'=>$view['rooms']];
            if (!$view['revision']) $config['source'] = $source;
            if ($this->files->configuration) {
                $config['primary'] = $this->db->fetchAssociative('SELECT revision,state FROM unit_layout WHERE unit_id=?', [$id]) ?: null;
            }
        } else {
            $config = CondoAmenities::read($cache, $id) + ['location'=>CondoMap::read($cache, $id)];
        }
        $areas = $cache->fetchAllAssociative('SELECT area_key,description,description_es FROM area_descriptions WHERE owner_type=? AND owner_id=? ORDER BY area_key', [$type,$id]);
        $channels = $unit ? $cache->fetchAllAssociative('SELECT channel,file_id,position,main FROM picture_channels WHERE unit_id=? ORDER BY channel,position,file_id', [$id]) : [];
        $references = $unit && $condo ? $cache->fetchAllKeyValue("SELECT p.id,o.checksum FROM photos p JOIN objects o ON o.file_id=p.id
            WHERE p.owner_type='condo' AND p.owner_id=? AND p.archived=0 AND o.variant='original' ORDER BY p.id", [$condo]) : [];
        if ($unit) {
            // Omit dormant selections for archived or detached properties.
            $eligible = $references + array_column(array_filter($photos, fn ($p) => !$p['archived']), 'checksum', 'id');
            $channels = array_values(array_filter($channels, fn ($row) => isset($eligible[$row['file_id']])));
        }
        $drafts = $this->drafts($this->scopes($type,$id,$condo));
        $checks = $unit ? (new ListingGuideProgress($this->db))->read($id) : null;
        return compact('type','id','condo','photos','config','areas','channels','references','drafts','checks') + ['environment'=>$this->environment];
    }

    public function download(string $type, int $id, ?int $condo, string $name, array $local)
    {
        $state = $this->state($type,$id,$condo);
        if ($local && ($this->environment !== 'dev' || array_diff_key($local, $state['drafts']))) {
            throw new BadRequestHttpException('Invalid local listing fields.');
        }
        return $this->archive->download($state + ['date'=>gmdate(DATE_ATOM),'name'=>$name,'local'=>$local],
            fn ($key) => $this->files->contents($key,'original')['bytes'] ?? null);
    }

    // Deleted assets get new IDs on recovery. A second restore reuses the
    // recovered originals, without ever matching across owners.
    private function match(array $saved, array $current): array
    {
        $map = [];
        $available = array_diff_key($current, $saved);
        foreach ($saved as $id=>$hash) {
            if (isset($current[$id])) {
                if ($current[$id] !== $hash) throw new ConflictHttpException('Photo contents changed.');
                $map[$id] = $id;
            } elseif (($key = array_search($hash, $available, true)) !== false) {
                $map[$id] = $key;
                unset($available[$key]);
            }
        }
        return $map;
    }

    // A revision-zero backup has no authoritative rooms, including v1 archives
    // written with an empty source. Never turn those suggestions into a save.
    private function prepareLayout(array &$saved, array $live, array $ids): string
    {
        $config = $saved['config'];
        $current = $live['config'];
        if (!$config['revision']) {
            $saved['config'] = $current;
            if (!$current['revision']) return 'automatic';
            $saved['areas'] = $live['areas'];
            $key = 'unit-'.$live['id'];
            $saved['drafts'][$key] = $live['drafts'][$key];
            $photos = array_column($live['photos'], null, 'id');
            foreach ($saved['photos'] as &$photo) {
                if (!isset($ids[$photo['id']])) continue;
                $currentPhoto = $photos[$ids[$photo['id']]];
                $photo['division'] = $currentPhoto['division'];
                $photo['details']['photo_room'] = $currentPhoto['details']['photo_room'];
            }
            unset($photo);
            return 'retain';
        }
        // Photo counts and revision numbers are not layout edits.
        $layout = static function ($data) {
            $rooms = array_map(static function ($room) {
                unset($room['pictures']);
                return $room;
            }, $data['rooms']);
            return [$data['layout'], $rooms];
        };
        if ($current['revision'] && $layout($config) === $layout($current)
            && ($config['primary']['state'] ?? $current['primary']['state'] ?? null) === ($current['primary']['state'] ?? null)) {
            $saved['config'] = $current;
            return 'unchanged';
        }
        return 'replace';
    }

    public function upload($stream, string $type, int $id, ?int $condo, int $actor): array
    {
        if ($this->files->previewOnly) throw new AccessDeniedHttpException();
        return $this->archive->receive($stream, $actor, "$type/$id", function ($path, $header) use ($type,$id,$condo,$actor) {
            return $this->archive->inspect($path, function ($saved, $read, $digest) use ($type,$id,$condo,$actor,$header) {
                if ($saved['type'] !== $type || $saved['id'] !== $id || $saved['condo'] !== $condo || $saved['environment'] !== $this->environment) {
                    throw new BadRequestHttpException('Choose a backup for this property and its current condo.');
                }
                $live = $this->state($type,$id,$condo);
                $ids = $this->match(array_column($saved['photos'],'checksum','id'),array_column($live['photos'],'checksum','id'));
                $layout = $type === 'unit' ? $this->prepareLayout($saved, $live, $ids) : null;
                $active = static fn ($s) => array_column(array_filter($s['photos'], fn ($p) => !$p['archived']), 'id');
                // Compare only matched originals in live ID space. Missing originals
                // are recovered, never counted as reactivations.
                $targetActive = array_intersect_key($ids, array_flip($active($saved)));
                $archive = count(array_diff($active($live), $targetActive));
                $reactivate = count(array_diff($targetActive, $active($live)));
                $shared = $type === 'condo' ? $this->shared->read($id) : null;
                $dependencies = $shared['revision'] ?? null;
                $refs = $this->match($saved['references'],$live['references']);
                if (array_diff(array_column($saved['channels'],'file_id'), array_column($saved['photos'],'id'), array_keys($refs))) {
                    throw new BadRequestHttpException('A referenced shared photo is unavailable. Check the condo first.');
                }
                $preview = $header['mode'] === 'preview';
                $expires = $preview ? time()+1800 : ($header['expires'] ?? 0);
                $ticket = $this->archive->ticket([$actor,$digest,$live,$dependencies,$expires]);
                if ($preview) {
                    $stats = static fn ($s) => [
                        'Active photos'=>count($active($s)), 'Archived photos'=>count($s['photos'])-count($active($s)),
                        'Area descriptions'=>count($s['areas']), 'Listing sections'=>count(array_filter($s['drafts'])),
                    ] + ($type === 'unit' ? ['Rooms'=>count($s['config']['rooms']), 'Guide checks'=>count($s['checks'] ?? [])]
                        : ['Enabled amenities'=>count(array_filter($s['config']['amenities']))]);
                    $after = $stats($saved);
                    $changed = [];
                    $labels = ['config'=>'Configuration', 'areas'=>'Descriptions', 'photos'=>'Photos and assignments',
                        'channels'=>'Photo order and covers', 'drafts'=>'Listing content', 'checks'=>'Checklist'];
                    foreach ($labels as $key=>$label) {
                        if ($live[$key] !== $saved[$key]) $changed[] = $label;
                    }
                    $after['Archived photos'] += count(array_diff(array_column($live['photos'],'id'),$ids));
                    return ['name'=>$saved['name'], 'date'=>$saved['date'], 'current'=>$stats($live), 'after'=>$after,
                        'changes'=>$changed, 'layout'=>$layout, 'archive'=>$archive, 'reactivate'=>$reactivate, 'linked'=>count($shared['linkedUnits'] ?? []), 'ticket'=>$ticket, 'expires'=>$expires,
                        'local'=>$saved['local']];
                }
                if (!is_int($expires) || time() > $expires || !hash_equals($ticket, (string)($header['ticket'] ?? ''))) {
                    throw new ConflictHttpException('Backup or property changed. Preview again.');
                }
                return $this->apply($live, $saved, $shared, $actor, $read, $ids + $refs);
            });
        });
    }

    private function apply(array $live, array $saved, ?array $shared, int $actor, callable $read, array $ids): array
    {
        $id = $saved['id'];
        $type = $saved['type'];
        $cache = $this->files->db;
        $rooms = [];
        $listings = [];
        $operation = function () use ($id,$type,$actor,$cache,$live,$saved,$read,$shared,&$rooms,&$ids,&$listings) {
            $cache->executeStatement('UPDATE photos SET position=position WHERE 0');
            if ($this->state($type,$id,$saved['condo']) !== $live) throw new ConflictHttpException('Preview again.');
            $listings = $shared ? $this->shared->listings($shared,$id) : [];
            $current = array_column($live['photos'],null,'id');
            $wanted = array_flip($ids);
            $keptRooms = [];
            $cache->update('photos',['cover'=>0],['owner_type'=>$type,'owner_id'=>$id]);
            foreach ($current as $key=>$old) {
                if ($type === 'unit') $cache->delete('photo_room',['photo_id'=>$key]);
                if (isset($wanted[$key])) continue;
                if ($type === 'unit' && $old['details']['photo_room']) $keptRooms[$key] = $old['details']['photo_room']['room_id'];
                $cache->delete('tour_photo',['photo_id'=>$key]);
                $cache->update('photos',['archived'=>1],['id'=>$key]);
                if (!$old['archived']) $this->files->record($key,$actor,'archive');
            }
            $rooms = $this->configuration($live,$saved);
            foreach ($keptRooms as $key=>$roomId) {
                if (in_array($roomId, $rooms, true)) $cache->insert('photo_room',['photo_id'=>$key,'room_id'=>$roomId]);
                else $cache->update('photos',['division'=>''],['id'=>$key]);
            }
            foreach ($live['areas'] as $area) {
                if ($type === 'unit' && !in_array((int)$area['area_key'], $rooms, true)) {
                    // Removed rooms have no active assignment in the primary configuration.
                    $cache->delete('area_descriptions',['owner_type'=>$type,'owner_id'=>$id,'area_key'=>$area['area_key']]);
                    continue;
                }
                $cache->update('area_descriptions',['description'=>'','description_es'=>''],
                    ['owner_type'=>$type,'owner_id'=>$id,'area_key'=>$area['area_key']]);
            }
            foreach ($saved['areas'] as $area) {
                if ($type === 'unit') {
                    if (!isset($rooms[$area['area_key']])) continue;
                    $area['area_key'] = $rooms[$area['area_key']];
                }
                $cache->executeStatement('REPLACE INTO area_descriptions (owner_type,owner_id,area_key,description,description_es) VALUES (?,?,?,?,?)',
                    [$type,$id,$area['area_key'],$area['description'],$area['description_es']]);
            }
            foreach ($saved['photos'] as $i=>$photo) {
                $original = $photo['id'];
                $details = $photo['details'];
                $hash = $photo['checksum'];
                unset($photo['details'],$photo['checksum'],$photo['id']);
                $key = $ids[$original] ?? $original;
                if (isset($current[$key])) {
                    if ($current[$key]['checksum'] !== $hash) throw new ConflictHttpException('Photo contents changed.');
                    $cache->update('photos',$photo,['id'=>$key]);
                } else {
                    $key = $this->files->create('property-photo',$actor,PhotoVariants::generate($read($i)));
                    $cache->insert('photos',$photo+['id'=>$key,'owner_type'=>$type,'owner_id'=>$id]);
                }
                $ids[$original] = $key;
                foreach (self::DETAILS as $table=>$_) {
                    $row = $details[$table];
                    $cache->delete($table,['photo_id'=>$key]);
                    if (!$row) continue;
                    if ($table === 'photo_room') $row['room_id'] = $rooms[$row['room_id']] ?? throw new BadRequestHttpException('Missing room.');
                    $cache->insert($table,['photo_id'=>$key]+$row);
                }
                $this->files->record($key,$actor,'restore');
            }
            if ($type === 'unit') {
                $cache->delete('picture_channels',['unit_id'=>$id]);
                foreach ($saved['channels'] as $row) {
                    $row['file_id'] = $ids[$row['file_id']] ?? $row['file_id'];
                    $cache->insert('picture_channels',['unit_id'=>$id]+$row);
                }
            }
        };
        $this->files->write($operation, function () use ($live,$saved,&$rooms,&$ids,$shared,&$listings) {
            $this->db->transactional(function () use ($live,$saved,&$rooms,$ids,$shared,$listings) {
                $this->persist($live,$saved,$rooms,$ids);
                if ($shared) $this->shared->propagate($saved['id'],$shared,$listings);
            });
        }, commitUnchanged: true);
        return ['restored'=>true,'rooms'=>(object)$rooms];
    }

    private function configuration(array $live, array $saved): array
    {
        $id = $saved['id'];
        $config = $saved['config'];

        if ($saved['type'] === 'condo') {
            $config['revision'] = $live['config']['revision'];
            CondoMap::save($this->files->db,$id,$config['location'] ?? ['clear'=>true]);
            CondoAmenities::save($this->files->db,$id,$config);
            return [];
        }
        if ($config === $live['config']) {
            return array_column($config['rooms'], 'id', 'id');
        }
        $config['revision'] = $live['config']['revision'];
        $existing = [];
        foreach ($live['config']['rooms'] as $room) {
            if (isset($room['id'])) $existing[$room['type'].':'.$room['sequence']] = $room['id'];
        }
        foreach ($config['rooms'] as &$room) {
            $room['id'] = $existing[$room['type'].':'.$room['sequence']] ?? null;
        }
        unset($room);
        $view = (new RoomPlan($this->files))->save($id, [], $config);
        return array_combine(array_column($saved['config']['rooms'],'id'), array_column($view['rooms'],'id'));
    }

    private function persist(array $live, array $saved, array &$rooms, array $ids): void
    {
        $id = $saved['id'];
        $unit = $saved['type'] === 'unit';
        $config = $saved['config'];
        $revision = $live['config']['revision'];
        $lock = $this->db->getDatabasePlatform()->getName() === 'mysql' ? ' FOR UPDATE' : '';
        if ($unit) {
            $row = $this->db->fetchAssociative('SELECT condo_id,type,baths,pax FROM unit WHERE id=?'.$lock, [$id]);
            if (!$row || ($row['condo_id'] ? (int)$row['condo_id'] : null) !== $saved['condo']) throw new ConflictHttpException('Unit changed.');
            unset($row['condo_id']);
            if (!$revision && $row !== $live['config']['source']) throw new ConflictHttpException('Unit details changed. Preview again.');
        }
        if ($this->files->configuration) {
            $store = new ConfigurationStore($this->db);
            if ($unit) {
                $primary = $this->db->fetchAssociative('SELECT revision,state FROM unit_layout WHERE unit_id=?'.$lock, [$id]) ?: null;
                if ($primary !== $live['config']['primary']) throw new ConflictHttpException('Layout changed. Preview again.');
            }
            if ($unit && $config !== $live['config']) {
                $beds = [];
                foreach ($config['rooms'] as $room) {
                    if ($room['beds']) $beds[$room['type'].':'.$room['sequence']] = $room['beds'];
                }
                $store->saveUnit($id,$revision,$config['layout'],$beds);
                // Native workspaces also load persisted MySQL suggestions. The
                // ordinary save path promotes suggestions to configured.
                if (($config['primary']['state'] ?? null) === 'suggested' && $this->files->db->getDatabasePlatform()->getName() === 'mysql') {
                    $this->db->update('unit_layout',['state'=>'suggested'],['unit_id'=>$id]);
                }
                if ($this->files->db->getDatabasePlatform()->getName() === 'mysql') {
                    $actual = $store->unit($id)['rooms'];
                    foreach ($config['rooms'] as $room) $rooms[$room['id']] = $actual[$room['type'].':'.$room['sequence']];
                }
            } elseif (!$unit) {
                $store->saveCondo($id,$revision,$config['amenities'] + array_fill_keys(array_keys(CondoAmenities::NAMES),null),
                    $config['amenityNotes'],$config['location'] ? array_values($config['location']) : null);
            }
        }
        $current = $this->drafts(array_keys($live['drafts']), true);
        if ($current !== $live['drafts']) throw new ConflictHttpException('Listing changed.');
        foreach ($current as $scope=>$row) {
            $payload = $saved['drafts'][$scope]['payload'] ?? '{}';
            if ($unit && $scope === "unit-$id") {
                $value = json_decode($payload, false, 64, JSON_THROW_ON_ERROR);
                if (isset($value->rooms)) {
                    $mapped = [];
                    foreach ($value->rooms as $old=>$data) if (isset($rooms[$old])) $mapped[$rooms[$old]] = $data;
                    $value->rooms = (object)$mapped;
                    $payload = json_encode($value, JSON_THROW_ON_ERROR);
                }
            }
            if ($payload === ($row['payload'] ?? '{}')) continue;
            $fields = ['revision'=>($row['revision'] ?? 0)+1,'payload'=>$payload];
            if ($row) $this->db->update('airbnb_listing_draft',$fields,['scope_key'=>$scope]);
            else $this->db->insert('airbnb_listing_draft',$fields+['scope_key'=>$scope]);
        }
        if ($unit) {
            $progress = new ListingGuideProgress($this->db);
            if ($progress->read($id) !== $live['checks']) throw new ConflictHttpException('Guide changed.');
            $checks = [];
            foreach ($saved['checks'] ?? [] as $key=>$flag) $checks[strtr((string)$key,$ids)] = $flag;
            $values = ['checks_json'=>json_encode($checks, JSON_THROW_ON_ERROR)];
            if ($live['checks'] !== null) $this->db->update('unit_listing_guide',$values,['unit_id'=>$id]);
            elseif ($saved['checks'] !== null) $this->db->insert('unit_listing_guide',$values+['unit_id'=>$id]);
        }
    }
}

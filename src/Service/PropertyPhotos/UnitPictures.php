<?php

namespace App\Service\PropertyPhotos;

use App\Service\Storage\PrivateFiles;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final class UnitPictures
{
    private const CHANNELS = ['Internal', 'Airbnb', 'HausIn'];

    public function __construct(private readonly PrivateFiles $files, private readonly Gallery $gallery)
    {
    }

    public function view(int $unit, ?int $condo): array
    {
        return $this->files->db->transactional(fn () => $this->snapshot($unit, $condo));
    }

    private function snapshot(int $unit, ?int $condo): array
    {
        $saved = [];
        foreach ($this->files->db->fetchAllAssociative(
            'SELECT * FROM picture_channels WHERE unit_id=? ORDER BY position, file_id', [$unit]
        ) as $row) {
            $saved[$row['channel']][$row['file_id']] = (bool) $row['main'];
        }
        $view = ['condoId'=>$condo, 'active'=>[], 'archive'=>[]];
        $view['areas'] = $this->gallery->areas('unit', $unit);
        // Keep unallocated shared photos out of non-Airbnb channels.
        $assigned = static fn (string $area): bool => !in_array(strtolower(trim($area)), ['', 'unassigned', 'archived'], true);
        $view['sharedAreas'] = $condo ? array_values(array_filter($this->gallery->areas('condo', $condo),
            static fn (array $area): bool => $assigned($area['key']))) : [];
        foreach (['unit'=>$unit, 'condo'=>$condo] as $type=>$owner) {
            if (!$owner) {
                continue;
            }
            foreach (['active','archive'] as $group) {
                if ($type === 'condo' && $group === 'archive') continue;
                foreach ($this->gallery->photos($type, $owner, $group === 'archive') as $photo) {
                    if ($type === 'condo') {
                        // All active condo photos belong to Airbnb. Keep the source allocation intact.
                        if (!$assigned($photo['division'])) {
                            $photo['division'] = 'Other';
                            $photo['airbnbOnly'] = true;
                        }
                        $photo['labels'] = ['Airbnb'];
                        if (empty($photo['airbnbOnly']) && isset($saved['HausIn'][$photo['id']])) {
                            $photo['labels'][] = 'HausIn';
                        }
                    }
                    $view[$group][] = $photo + ['type'=>$type, 'owner'=>$owner];
                }
            }
        }
        $private = [];
        foreach (self::CHANNELS as $name) {
            $eligible = [];
            foreach ($view['active'] as $photo) {
                if ($name !== 'Airbnb' && !empty($photo['airbnbOnly'])) continue;
                if ($name !== 'Internal' && !in_array($name, $photo['labels'], true)) {
                    continue;
                }
                $eligible[$photo['id']] = true;
                if ($name === 'Internal' && $photo['type'] === 'unit') {
                    $private[$photo['id']] = true;
                }
            }
            $view['channels'][$name] = self::channel($saved[$name] ?? [], $eligible,
                $name === 'Airbnb' ? AirbnbPackage::sharedIds($view) : []);
        }
        [$view['channels']['Internal']['main'], $view['thumbnailSelected']] = self::thumbnail(
            $view['channels']['Internal']['order'], $saved['Internal'] ?? [], $private, $view['channels']['Airbnb']['main']
        );
        $view['revision'] = hash('sha256', json_encode($view, JSON_THROW_ON_ERROR));

        foreach ($view['active'] as $i=>$photo) {
            $division = trim($photo['division'] ?? '');
            $space = AirbnbPackage::name($division);
            // The dashboard retains named areas such as Front Desk even when Airbnb groups them under Additional photos.
            $view['active'][$i]['tourRank'] = $space === 'Additional Photos' && strcasecmp($division, 'Other') !== 0
                ? 15 : AirbnbPackage::tourRank($space);
        }
        return $view;
    }

    /** Only a saved Internal main is explicit. Shared images are never automatic defaults. */
    public static function thumbnail(array $order, array $saved, array $private, ?string $airbnb): array
    {
        $first = null;
        foreach ($order as $id) {
            if (!empty($saved[$id])) return [$id, true];
            if (isset($private[$id])) $first ??= $id;
        }
        return [isset($private[$airbnb]) ? $airbnb : $first, false];
    }

    public static function channel(array $saved, array $eligible, array $sharedIds): array
    {
        $shared = array_fill_keys($sharedIds, true);
        $eligible = array_diff_key($eligible, $shared) + $shared;
        $known = array_intersect_key($saved, $eligible);
        $order = array_keys($known + $eligible);
        $main = array_search(true, $known, true);
        return ['order'=>$order, 'main'=>$main !== false ? $main : ($order[0] ?? null)];
    }

    public function update(int $unit, ?int $condo, int $actor, array $input): array
    {
        $db = $this->files->db;
        return $this->files->write(function () use ($unit, $condo, $actor, $input, $db) {
            $db->executeStatement('UPDATE picture_channels SET position=position WHERE 0');
            $view = $this->snapshot($unit, $condo);
            if (($input['revision'] ?? null) !== $view['revision']) {
                throw new ConflictHttpException('Gallery changed. Refresh before saving.');
            }
            $action = $input['action'] ?? null;
            $channel = $input['channel'] ?? 'Internal';
            $listing = $action === 'airbnbSelection';
            if ($listing && (!isset($input['ids']) || array_diff(array_keys($input), ['revision','ids','action']))) {
                throw new BadRequestHttpException('Invalid Airbnb selection.');
            }
            $ids = $input['ids'] ?? [];
            $archived = $action === 'restore' || ($action === 'delete' && ($input['archived'] ?? false) === true);
            $available = array_column($view[$archived ? 'archive' : 'active'], null, 'id');
            if (!in_array($channel, self::CHANNELS, true) || !is_array($ids) || !array_is_list($ids)
                || (!$ids && !$listing) || count(array_filter($ids, 'is_string')) !== count($ids)
                || count(array_unique($ids)) !== count($ids) || array_diff($ids, array_keys($available))) {
                throw new BadRequestHttpException('Invalid selection.');
            }
            if ($listing) {
                $ids = array_merge($ids, array_diff(AirbnbPackage::sharedIds($view), $ids));
            }
            // Validate the whole batch before writing any unit or shared selections.
            foreach ($ids as $id) {
                if ($available[$id]['type'] !== 'condo') continue;
                if (is_array($input['remove'] ?? null) && in_array('Airbnb', $input['remove'], true)) {
                    throw new BadRequestHttpException('Archive shared Airbnb photos in Condo Details.');
                }
                if ($listing || in_array($action, ['order','cover'], true)) continue;
                if (!in_array($action, ['edit','bulk'], true)
                    || array_diff(array_keys($input), ['revision','ids','action','add','remove','channel'])) {
                    throw new BadRequestHttpException('Manage shared photos in Condo Details.');
                }
            }
            if ($action === 'tourOrder' || $action === 'tourCover') {
                $room = $available[$ids[0]]['roomId'];
                $members = array_filter($available, static fn ($p) => $p['type'] === 'unit' && $p['roomId'] === $room);
                if (array_diff($ids, array_keys($members)) || count($ids) !== ($action === 'tourOrder' ? count($members) : 1)) {
                    throw new BadRequestHttpException('Select pictures from one unit room.');
                }
                uasort($members, static fn ($a, $b) => ($a['tourPosition'] ?? PHP_INT_MAX) <=> ($b['tourPosition'] ?? PHP_INT_MAX));
                $order = $action === 'tourOrder' ? $ids : array_keys($members);
                $cover = $action === 'tourCover' ? $ids[0] : (array_key_first(array_filter($members,
                    static fn ($p) => $p['tourCover'])) ?? array_key_first($members));
                foreach ($order as $pos=>$id) {
                    $db->executeStatement('REPLACE INTO tour_photo (photo_id,position,cover) VALUES (?,?,?)',
                        [$id, $pos, (int) ($cover === $id)]);
                }
                $this->files->record($ids[0], $actor, "unit/$unit/$action");
            } elseif ($listing || $action === 'order' || $action === 'cover') {
                if ($listing) {
                    $channel = 'Airbnb';
                    $previous = $view['channels'][$channel]['order'];
                    foreach (['remove'=>array_diff($previous, $ids), 'add'=>array_diff($ids, $previous)] as $key=>$changed) {
                        foreach ($changed as $id) {
                            $this->apply($unit, $actor, $available[$id], ['action'=>'bulk','ids'=>[$id],$key=>[$channel]]);
                        }
                    }
                    $order = $ids;
                    $main = $ids[0] ?? null;
                } else {
                    $current = $view['channels'][$channel];
                    if (array_diff($ids, $current['order']) || ($action === 'order'
                        ? count($ids) !== count($current['order']) : count($ids) !== 1)) {
                        throw new BadRequestHttpException('Invalid channel selection.');
                    }
                    $order = $action === 'order' ? $ids : $current['order'];
                    $main = $action === 'cover' ? $ids[0] : $current['main'];
                    if ($action === 'order' && $channel === 'Internal' && !$view['thumbnailSelected']) {
                        $main = null;
                    }
                }
                $db->update('picture_channels', ['main'=>0], ['unit_id'=>$unit,'channel'=>$channel]);
                // Archived selections survive for restore. Reserve distinct positions after
                // the active order so they cannot collide in MySQL's media_channel index.
                $saved = $db->fetchFirstColumn('SELECT file_id FROM picture_channels
                    WHERE unit_id=? AND channel=? ORDER BY position, file_id', [$unit, $channel]);
                $order = array_merge($order, array_diff($saved, $order));
                foreach ($order as $position=>$id) {
                    $db->executeStatement('REPLACE INTO picture_channels (unit_id,channel,file_id,position,main) VALUES (?,?,?,?,?)', [$unit,$channel,$id,$position,(int) ($id === $main)]);
                }
                if ($ids) $this->files->record($ids[0], $actor, "unit/$unit/$channel/$action");
            } else {
                foreach ($ids as $id) {
                    $this->apply($unit, $actor, $available[$id], $input);
                }
            }

            return $this->snapshot($unit, $condo);
        });
    }

    public static function appendChannel(PrivateFiles $files, int $unit, string $channel, string $id): void
    {
        $position = $files->db->fetchOne('SELECT COALESCE(MAX(position),-1)+1 FROM picture_channels WHERE unit_id=? AND channel=?', [$unit,$channel]);
        $files->db->executeStatement('REPLACE INTO picture_channels (unit_id,channel,file_id,position)
            VALUES (?,?,?,?)', [$unit, $channel, $id, $position]);
    }

    private function apply(int $unit, int $actor, array $photo, array $input): void
    {
        $action = $input['action'] ?? '';
        $id = $photo['id'];
        if (in_array($action, ['archive','restore','delete'], true)) {
            $this->gallery->change($photo['type'], $photo['owner'], $actor, $id, $input);
            return;
        }
        if (!in_array($action, ['bulk','edit'], true) || ($action === 'edit' && count($input['ids']) !== 1)) {
            throw new BadRequestHttpException('Unknown photo action.');
        }
        foreach (['add','remove'] as $key) {
            $values = $input[$key] ?? [];
            if (!is_array($values) || !array_is_list($values)) {
                throw new BadRequestHttpException('Invalid labels.');
            }
            foreach ($values as $value) {
                if (!in_array($value, ['Airbnb','HausIn'], true)) {
                    throw new BadRequestHttpException('Unknown label.');
                }
            }
        }
        $changes = array_intersect_key($input, $action === 'edit'
            ? ['roomId'=>1,'division'=>1,'captionEs'=>1,'altEs'=>1,'caption'=>1,'alt'=>1,'adjustments'=>1] : ['roomId'=>1,'division'=>1]);
        $labels = array_values(array_unique(array_diff(
            array_merge($photo['labels'], $input['add'] ?? []), $input['remove'] ?? []
        )));
        $db = $this->files->db;
        foreach (['Airbnb','HausIn'] as $name) {
            $key = ['unit_id'=>$unit,'channel'=>$name,'file_id'=>$id];
            if (!in_array($name, $labels, true)) {
                $db->delete('picture_channels', $key);
            } elseif (!in_array($name, $photo['labels'], true)) {
                self::appendChannel($this->files, $unit, $name, $id);
            }
        }
        if ($photo['type'] === 'unit') {
            $changes['labels'] = $labels;
        } else {
            $this->files->record($id, $actor, "unit/$unit/selection");
            return;
        }
        unset($photo['roomId'], $photo['adjustments']);
        $this->gallery->change($photo['type'], $photo['owner'], $actor, $id, ['action'=>'edit'] + $changes + $photo);
    }
}

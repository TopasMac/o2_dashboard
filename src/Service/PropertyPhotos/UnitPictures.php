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
        foreach (['unit'=>$unit, 'condo'=>$condo] as $type=>$owner) {
            if (!$owner) {
                continue;
            }
            foreach (['active','archive'] as $group) {
                foreach ($this->gallery->photos($type, $owner, $group === 'archive') as $photo) {
                    if ($type === 'condo') {
                        // Condo library labels never opt every linked unit into a listing.
                        $photo['labels'] = array_values(array_filter(['Airbnb','HausIn'],
                            fn ($name) => isset($saved[$name][$photo['id']])));
                    }
                    $view[$group][] = $photo + ['type'=>$type, 'owner'=>$owner];
                }
            }
        }
        foreach (self::CHANNELS as $name) {
            $eligible = [];
            $fallback = null;
            foreach ($view['active'] as $photo) {
                if ($name !== 'Internal' && !in_array($name, $photo['labels'], true)) {
                    continue;
                }
                $eligible[$photo['id']] = true;
                if ($name === 'Internal' && $photo['cover']) {
                    $fallback ??= $photo['id'];
                }
            }
            $known = array_intersect_key($saved[$name] ?? [], $eligible);
            $order = array_keys($known + $eligible);
            $main = array_search(true, $known, true);
            $view['channels'][$name] = [
                'order'=>$order,
                'main'=>$main !== false ? $main : ($fallback ?? ($order[0] ?? null)),
            ];
        }
        $view['revision'] = hash('sha256', json_encode($view, JSON_THROW_ON_ERROR));

        return $view;
    }

    public function update(int $unit, ?int $condo, int $actor, array $input): array
    {
        $db = $this->files->db;
        return $db->transactional(function () use ($unit, $condo, $actor, $input, $db) {
            $db->executeStatement('UPDATE picture_channels SET position=position WHERE 0');
            $view = $this->snapshot($unit, $condo);
            if (($input['revision'] ?? null) !== $view['revision']) {
                throw new ConflictHttpException('Gallery changed. Refresh before saving.');
            }
            $action = $input['action'] ?? null;
            $channel = $input['channel'] ?? 'Internal';
            $ids = $input['ids'] ?? [];
            $available = array_column($view[$action === 'restore' ? 'archive' : 'active'], null, 'id');
            if (!in_array($channel, self::CHANNELS, true) || !is_array($ids) || !array_is_list($ids)
                || !$ids || count(array_filter($ids, 'is_string')) !== count($ids)
                || count(array_unique($ids)) !== count($ids) || array_diff($ids, array_keys($available))) {
                throw new BadRequestHttpException('Invalid selection.');
            }
            if ($action === 'order' || $action === 'cover') {
                $current = $view['channels'][$channel];
                if (array_diff($ids, $current['order']) || ($action === 'order'
                    ? count($ids) !== count($current['order']) : count($ids) !== 1)) {
                    throw new BadRequestHttpException('Invalid channel selection.');
                }
                $order = $action === 'order' ? $ids : $current['order'];
                $main = $action === 'cover' ? $ids[0] : $current['main'];
                $db->update('picture_channels', ['main'=>0], ['unit_id'=>$unit,'channel'=>$channel]);
                foreach ($order as $position=>$id) {
                    $db->executeStatement('INSERT INTO picture_channels (unit_id,channel,file_id,position,main)
                        VALUES (?,?,?,?,?) ON CONFLICT(unit_id,channel,file_id) DO UPDATE SET
                        position=excluded.position, main=excluded.main', [$unit,$channel,$id,$position,(int) ($id === $main)]);
                }
                $this->files->record($ids[0], $actor, "unit/$unit/$channel/$action");
            } else {
                foreach ($ids as $id) {
                    $this->apply($unit, $actor, $available[$id], $input);
                }
            }

            return $this->snapshot($unit, $condo);
        });
    }

    private function apply(int $unit, int $actor, array $photo, array $input): void
    {
        $action = $input['action'] ?? '';
        $id = $photo['id'];
        if (in_array($action, ['archive','restore'], true)) {
            $this->gallery->change($photo['type'], $photo['owner'], $actor, $id, ['action'=>$action]);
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
            ? ['roomId'=>1,'division'=>1,'caption'=>1,'alt'=>1] : ['roomId'=>1,'division'=>1]);
        $labels = array_values(array_unique(array_diff(
            array_merge($photo['labels'], $input['add'] ?? []), $input['remove'] ?? []
        )));
        $db = $this->files->db;
        foreach (['Airbnb','HausIn'] as $name) {
            $key = ['unit_id'=>$unit,'channel'=>$name,'file_id'=>$id];
            if (!in_array($name, $labels, true)) {
                $db->delete('picture_channels', $key);
            } elseif (!in_array($name, $photo['labels'], true)) {
                $position = $db->fetchOne('SELECT COALESCE(MAX(position),-1)+1 FROM picture_channels WHERE unit_id=? AND channel=?', [$unit,$name]);
                $db->executeStatement('INSERT INTO picture_channels (unit_id,channel,file_id,position)
                    VALUES (?,?,?,?) ON CONFLICT(unit_id,channel,file_id) DO NOTHING', [$unit, $name, $id, $position]);
            }
        }
        if ($photo['type'] === 'unit') {
            $changes['labels'] = $labels;
        } else {
            $this->files->record($id, $actor, "unit/$unit/selection");
            // Only edit shared source metadata when explicitly requested.
            if (!$changes) {
                return;
            }
            $changes['labels'] = json_decode($db->fetchOne('SELECT labels FROM photos WHERE id=?', [$id]), true);
        }
        unset($photo['roomId']);
        $this->gallery->change($photo['type'], $photo['owner'], $actor, $id, ['action'=>'edit'] + $changes + $photo);
    }
}

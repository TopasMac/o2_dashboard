<?php

namespace App\Service\PropertyPhotos;

use App\Service\Storage\PrivateFiles;
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Symfony\Component\String\Slugger\AsciiSlugger;

final class Gallery
{
    private readonly Connection $db;

    public function __construct(private readonly PrivateFiles $files)
    {
        $this->db = $files->db;
    }

    public function areas(string $type, int $owner): array
    {
        $rows = $this->db->fetchAllAssociative(
            'SELECT area_key AS `key`, description, description_es AS descriptionEs FROM area_descriptions
             WHERE owner_type=? AND owner_id=? ORDER BY LOWER(area_key)', [$type, $owner]);
        if ($type === 'unit') {
            foreach ($rows as &$row) {
                $row['key'] = (int) $row['key'];
            }
        } else {
            $rows = array_values(array_filter($rows, static fn ($a) => CondoAmenities::photoArea($a['key']) === $a['key']));
            $enabled = CondoAmenities::areas($this->db, $owner);
            foreach ($rows as $i=>$area) {
                $rows[$i]['configured'] = in_array($area['key'], $enabled, true);
            }
            $existing = array_column($rows, 'key');
            foreach ($enabled as $name) {
                if (!in_array($name, $existing, true)) {
                    $rows[] = ['key'=>$name, 'description'=>'', 'descriptionEs'=>'', 'configured'=>true];
                }
            }
        }
        return $rows;
    }

    public static function areaText(array $data): array
    {
        $text = [];
        foreach (['description','descriptionEs'] as $field) {
            if ($field === 'descriptionEs' && !isset($data[$field])) continue;
            if (!is_string($data[$field] ?? null) || mb_strlen($data[$field]) > 2000) {
                throw new BadRequestHttpException('Check area descriptions (maximum 2,000 characters per language).');
            }
            $text[$field] = trim($data[$field]);
        }
        return $text;
    }

    public function saveArea(string $type, int $owner, array $data): void
    {
        $key = $data['key'] ?? null;
        $text = self::areaText($data);
        $this->files->write(function () use ($type, $owner, $key, $text) {
            $this->lockGallery($type, $owner);
            if ($type === 'unit') {
                if (!is_int($key) || !$this->db->fetchOne(
                    'SELECT 1 FROM unit_room WHERE unit_id=? AND id=? AND active=1', [$owner, $key])) {
                    throw new BadRequestHttpException('Choose a saved room in this unit.');
                }
            } elseif (!is_string($key) || CondoAmenities::photoArea($key) !== $key || trim($key) === '' || trim($key) !== $key || mb_strlen($key) > 100) {
                throw new BadRequestHttpException('Enter a shared area name up to 100 characters.');
            }
            if (!isset($text['descriptionEs'])) {
                $stored = $this->db->fetchOne(
                    'SELECT description_es FROM area_descriptions WHERE owner_type=? AND owner_id=? AND area_key=?',
                    [$type, $owner, $key]);
                $text['descriptionEs'] = $stored === false ? '' : $stored;
            }
            $this->db->executeStatement('REPLACE INTO area_descriptions
                (owner_type,owner_id,area_key,description,description_es) VALUES (?,?,?,?,?)',
                [$type, $owner, $key, $text['description'], $text['descriptionEs']]);
        });
    }

    public function photos(string $type, int $owner, bool $archived = false): array
    {
        $mysql = $this->db->getDatabasePlatform()->getName() === 'mysql';
        $enhanced = $mysql ? '0' : "EXISTS(SELECT 1 FROM objects WHERE file_id=p.id AND variant='enhanced')";
        $bedroom = $mysql ? "CONCAT('Bedroom ',r.sequence)" : "'Bedroom ' || r.sequence";
        $rows = $this->db->fetchAllAssociative(
            "SELECT p.id, COALESCE(es.caption_es,'') AS captionEs, COALESCE(es.alt_es,'') AS altEs,
                    $enhanced AS hasEnhanced, n.filename AS originalFilename, a.settings AS adjustments, t.position AS tourPosition, t.cover AS tourCover, r.id AS roomId, CASE WHEN r.type='bedroom' THEN $bedroom
                    WHEN r.type='studio' AND r.custom_name='' THEN 'Sleeping Area'
                    ELSE COALESCE(r.display_name,p.division) END AS division, p.caption, p.alt, p.labels, p.cover, f.created, o.width, o.height, o.size
             FROM photos p JOIN files f ON f.id=p.id JOIN objects o ON o.file_id=p.id AND o.variant='original'
             LEFT JOIN photo_translations es ON es.photo_id=p.id
             LEFT JOIN photo_upload_names n ON n.photo_id=p.id
             LEFT JOIN photo_adjustments a ON a.photo_id=p.id
             LEFT JOIN tour_photo t ON t.photo_id=p.id
             LEFT JOIN photo_room pr ON pr.photo_id=p.id
             LEFT JOIN unit_room r ON r.id=pr.room_id AND r.unit_id=p.owner_id AND p.owner_type='unit'
             WHERE p.owner_type=? AND p.owner_id=? AND p.archived=? ORDER BY p.position",
            [$type, $owner, (int) $archived]
        );
        $guide = $this->db->fetchAllKeyValue('SELECT photo_id, recommendation FROM photo_guide
            JOIN photos ON photos.id=photo_id WHERE owner_type=? AND owner_id=?', [$type, $owner]);
        foreach ($rows as &$row) {
            // Normalize legacy allocations on read without modifying stored media.
            if ($type === 'condo') {
                $row['tag'] = CondoAmenities::photoTag($row['division'] ?? '');
                $row['division'] = CondoAmenities::photoArea($row['division'] ?? '');
            }
            if (isset($guide[$row['id']])) {
                $row['recommendation'] = json_decode($guide[$row['id']], true, 4, JSON_THROW_ON_ERROR);
            }
            if ($type === 'unit' && !$row['roomId'] && $row['division'] === 'Other') {
                $row['roomId'] = 'other';
            }
            $row['adjustments'] = json_decode($row['adjustments'] ?? 'null', true, 4, JSON_THROW_ON_ERROR);
            $row['cover'] = (bool) $row['cover'];
            $row['labels'] = json_decode($row['labels'], true, 8, JSON_THROW_ON_ERROR);
        }

        return $rows;
    }

    public function read(string $type, int $owner, string $id, string $variant): array
    {
        $exists = $this->db->fetchOne(
            'SELECT 1 FROM photos WHERE owner_type=? AND owner_id=? AND id=?', [$type, $owner, $id]
        );
        if (!$exists) {
            throw new NotFoundHttpException();
        }

        return $this->files->contents($id, $variant) ?? throw new NotFoundHttpException();
    }

    public function exportMime(string $id, string $variant): string
    {
        return $this->db->fetchOne('SELECT mime FROM objects WHERE file_id=? AND variant=?', [$id, $variant])
            ?: throw new NotFoundHttpException();
    }

    public function downloadName(string $type, int $owner, string $name, string $id, string $mime): string
    {
        $slugger = new AsciiSlugger();
        $slug = static fn (string $text) => substr((string) $slugger->slug($text, '_'), 0, 80);
        $property = $slug($name) ?: ucfirst($type).'_'.$owner;
        $extension = match ($mime) {
            'image/jpeg'=>'jpg', 'image/png'=>'png', 'image/webp'=>'webp',
        };
        foreach ([false, true] as $archived) {
            $photos = $this->photos($type, $owner, $archived);
            if (!in_array($id, array_column($photos, 'id'), true)) {
                continue;
            }
            // Match Photo Tour, using stable source order for photos without a custom position.
            usort($photos, static fn ($a, $b) => ($a['tourPosition'] ?? PHP_INT_MAX) <=> ($b['tourPosition'] ?? PHP_INT_MAX));
            $counts = [];
            foreach ($photos as $photo) {
                $area = $slug($photo['division']) ?: 'Unassigned';
                $key = strtolower($area);
                $counts[$key] = ($counts[$key] ?? 0) + 1;
                if ($photo['id'] === $id) {
                    return sprintf('%s_%s%s_%02d.%s', $property, $area, $archived ? '_Archived' : '', $counts[$key], $extension);
                }
            }
        }
        throw new NotFoundHttpException();
    }

    public function upload(string $type, int $owner, int $actor, string $bytes, int|string|null $room = null, ?string $filename = null, ?string $area = null): string
    {
        $variants = PhotoVariants::generate($bytes);

        return $this->files->write(function () use ($type, $owner, $actor, $variants, $room, $filename, $area) {
            if ($area !== null && ($type !== 'condo' || trim($area) === '' || mb_strlen($area) > 100 || trim($area) !== $area)) {
                throw new BadRequestHttpException('Choose a shared area.');
            }
            $this->lockGallery($type, $owner);
            $existing = $this->db->fetchAssociative(
                "SELECT p.id, p.archived FROM photos p JOIN objects o ON p.id=o.file_id
                 WHERE p.owner_type=? AND p.owner_id=? AND o.variant='original' AND o.checksum=?",
                [$type, $owner, hash('sha256', $variants['original']['bytes'])]
            );
            if ($existing) {
                if ($existing['archived']) {
                    throw new BadRequestHttpException('Already archived. Restore it from the archive.');
                }

                return $existing['id'];
            }
            $id = $this->files->create('property-photo', $actor, $variants);
            $this->db->insert('photos', [
                'id'=>$id, 'owner_type'=>$type, 'owner_id'=>$owner,
                'position'=>$this->nextPosition($type, $owner),
                'division'=>$area ?? '',
                'cover'=>(int) !$this->photos($type, $owner),
            ]);
            if ($room !== null) {
                if ($type !== 'unit') {
                    throw new BadRequestHttpException('Choose a unit picture.');
                }
                $this->db->update('photos', ['division'=>$this->assignRoom($owner, $id, $room)], ['id'=>$id]);
            }
            if ($filename !== null && $filename !== '') {
                $name = PhotoVariants::filename($filename);
                $this->db->insert('photo_upload_names', ['photo_id'=>$id, 'filename'=>$name]);
            }
            $this->files->record($id, $actor, 'upload');

            return $id;
        });
    }

    private function assignRoom(int $owner, string $id, mixed $room): string
    {
        $other = $room === 'other';
        if (!$other && $room !== null && (!is_int($room) || !$this->db->fetchOne(
            'SELECT 1 FROM unit_room WHERE unit_id=? AND id=? AND active=1', [$owner, $room]
        ))) {
            throw new BadRequestHttpException('Choose a room belonging to this unit.');
        }
        $existing = $this->db->fetchOne(
            "SELECT COALESCE(pr.room_id, CASE WHEN p.division='Other' THEN 'other' END)
             FROM photos p LEFT JOIN photo_room pr ON pr.photo_id=p.id WHERE p.id=?", [$id]
        );
        if ($existing !== $room) {
            $this->db->delete('tour_photo', ['photo_id'=>$id]);
        }
        $this->db->delete('photo_room', ['photo_id'=>$id]);
        if (is_int($room)) {
            $this->db->insert('photo_room', ['photo_id'=>$id,'room_id'=>$room]);
        }
        return $other ? 'Other' : '';
    }

    // Acquire the SQLite writer lock before reading order, duplicates or cover state.
    private function lockGallery(string $type, int $owner): void
    {
        $this->db->executeStatement('UPDATE photos SET position=position WHERE owner_type=? AND owner_id=? AND 0', [$type,$owner]);
    }

    private function nextPosition(string $type, int $owner): int
    {
        return (int) $this->db->fetchOne('SELECT COALESCE(MAX(position),0)+1 FROM photos WHERE owner_type=? AND owner_id=?', [$type,$owner]);
    }

    public function changeShared(int $owner, int $actor, array $input): void
    {
        $ids = $input['ids'] ?? null;
        $action = $input['action'] ?? null;
        $archived = $input['archived'] ?? null;
        $area = $input['division'] ?? null;
        if (is_string($area)) $area = CondoAmenities::photoArea($area);
        if (!is_array($ids) || !array_is_list($ids) || !$ids || count(array_filter($ids, 'is_string')) !== count($ids)
            || count(array_unique($ids)) !== count($ids) || !is_bool($archived)
            || !in_array($action, $archived ? ['restore','delete'] : ['move','archive','delete'], true)) {
            throw new BadRequestHttpException('Check the shared photo selection.');
        }
        $this->files->write(function () use ($owner, $actor, $ids, $action, $archived, $area) {
            $this->lockGallery('condo', $owner);
            $active = $this->photos('condo', $owner);
            $archive = $this->photos('condo', $owner, true);
            if (array_diff($ids, array_column($archived ? $archive : $active, 'id'))) {
                throw new BadRequestHttpException('Selection changed. Refresh the condo gallery.');
            }
            $move = $action === 'move' || ($action === 'restore' && $area !== null);
            if ($move) {
                $areas = array_merge(['Other','Unassigned'], array_column($this->areas('condo', $owner), 'key'),
                    array_column($active, 'division'), array_column($archive, 'division'));
                if (!is_string($area) || !trim($area) || !in_array($area, $areas, true)) {
                    throw new BadRequestHttpException('Choose a shared area.');
                }
            }
            foreach ($ids as $id) {
                if ($action !== 'move') {
                    $this->change('condo', $owner, $actor, $id, ['action'=>$action, 'archived'=>$archived]);
                }
                if ($move) {
                    $this->db->update('photos', ['division'=>$area], ['id'=>$id]);
                    $this->files->record($id, $actor, 'move');
                }
            }
        });
    }

    public function change(string $type, int $owner, int $actor, string $id, array $input): void
    {
        $this->files->write(function () use ($type, $owner, $actor, $id, $input) {
            $this->lockGallery($type, $owner);
            $photo = $this->db->fetchAssociative('SELECT * FROM photos WHERE owner_type=? AND owner_id=? AND id=?', [$type,$owner,$id]);
            $action = $input['action'] ?? '';
            $archived = $action === 'restore' || ($action === 'delete' && ($input['archived'] ?? false) === true);
            if (!$photo || (bool) $photo['archived'] !== $archived) {
                throw new NotFoundHttpException();
            }
            switch ($action) {
                case 'edit':
                    if ($type === 'unit') {
                        // Preserve unlinked legacy labels until a specific room is assigned.
                        $input['division'] = $photo['division'];
                        if (array_key_exists('roomId', $input)) {
                            $input['division'] = $this->assignRoom($owner, $id, $input['roomId']);
                        }
                    } elseif (array_key_exists('roomId', $input)) {
                        throw new BadRequestHttpException('Unit rooms cannot be assigned to condo pictures.');
                    }
                    if ($type === 'condo' && is_string($input['division'] ?? null)) {
                        $tag = $input['tag'] ?? '';
                        if (!is_string($tag) || ($tag !== '' && ($input['division'] !== 'Other' || !CondoAmenities::photoTag($tag)))) {
                            throw new BadRequestHttpException('Choose an optional tag for Other photos.');
                        }
                        if ($input['division'] === 'Other') {
                            $input['division'] = CondoAmenities::photoTag($tag) ??
                                (array_key_exists('tag', $input) ? 'Other' : (CondoAmenities::photoTag($photo['division'] ?? '') ?? 'Other'));
                        }
                    }
                    if (array_key_exists('adjustments', $input)) {
                        throw new BadRequestHttpException('Use the photo package importer for enhancements.');
                    }
                    $changes = self::metadata($input);
                    if (array_key_exists('captionEs', $input) || array_key_exists('altEs', $input)) {
                        $spanish = self::metadata(['labels'=>[], 'division'=>'',
                            'caption'=>$input['captionEs'] ?? null, 'alt'=>$input['altEs'] ?? null]);
                        $this->db->executeStatement(
                            'REPLACE INTO photo_translations(photo_id, caption_es, alt_es) VALUES (?, ?, ?)',
                            [$id, $spanish['caption'], $spanish['alt']]
                        );
                    }
                    break;
                case 'cover':
                    $this->db->update('photos', ['cover'=>0], ['owner_type'=>$type, 'owner_id'=>$owner, 'cover'=>1]);
                    $changes = ['cover'=>1];
                    break;
                case 'earlier':
                case 'later':
                    $list = array_column($this->photos($type, $owner), 'id');
                    $index = array_search($id, $list, true);
                    $other = $list[$index + ($action === 'earlier' ? -1 : 1)] ?? null;
                    if (!$other) {
                        return;
                    }
                    $changes = ['position'=>$this->db->fetchOne('SELECT position FROM photos WHERE id=?', [$other])];
                    $this->db->update('photos', ['position'=>$photo['position']], ['id'=>$other]);
                    break;
                case 'delete':
                    foreach (['photo_room','tour_photo','photo_adjustments','photo_translations','photo_upload_names'] as $table) {
                        $this->db->delete($table, ['photo_id'=>$id]);
                    }
                    $this->db->delete('picture_channels', ['file_id'=>$id]);
                    $this->db->delete('photos', ['id'=>$id]);
                    $this->db->delete('objects', ['file_id'=>$id]);
                    // Keep only the file identifier and audit trail.
                    break;
                case 'archive':
                    $this->db->delete('tour_photo', ['photo_id'=>$id]);
                    $changes = ['archived'=>1, 'cover'=>0];
                    break;
                case 'restore':
                    $changes = ['archived'=>0, 'cover'=>(int) !$this->photos($type, $owner), 'position'=>$this->nextPosition($type, $owner)];
                    break;
                default:
                    throw new BadRequestHttpException('Unknown photo action.');
            }
            if ($action === 'restore' && array_key_exists('roomId', $input)) {
                if ($type !== 'unit') {
                    throw new BadRequestHttpException('Shared photos belong to the condo.');
                }
                $changes['division'] = $this->assignRoom($owner, $id, $input['roomId']);
            }
            if ($action !== 'delete') {
                $this->db->update('photos', $changes, ['id'=>$id]);
            }
            if (in_array($action, ['archive','delete'], true) && $photo['cover']) {
                $first = $this->photos($type, $owner)[0] ?? null;
                if ($first) {
                    $this->db->update('photos', ['cover'=>1], ['id'=>$first['id']]);
                }
            }
            $this->files->record($id, $actor, $action);
        });
    }

    public static function metadata(array $input): array
    {
        $labels = $input['labels'] ?? null;
        if (!is_array($labels) || !array_is_list($labels) || count($labels) > 2) {
            throw new BadRequestHttpException('Invalid labels.');
        }
        foreach ($labels as $label) {
            if (!in_array($label, ['Airbnb', 'HausIn'], true)) {
                throw new BadRequestHttpException('Unknown label.');
            }
        }
        $fields = ['labels'=>json_encode(array_values(array_unique($labels)))];
        foreach (['division'=>100, 'alt'=>500, 'caption'=>1000] as $field=>$limit) {
            if (!is_string($input[$field] ?? null) || mb_strlen($input[$field]) > $limit) {
                throw new BadRequestHttpException("Invalid $field (maximum $limit characters).");
            }
            $fields[$field] = trim($input[$field]);
        }

        return $fields;
    }
}

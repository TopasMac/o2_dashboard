<?php

namespace App\Service\PropertyPhotos;

use App\Service\Storage\PrivateFiles;
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

final class Gallery
{
    private readonly Connection $db;

    public function __construct(private readonly PrivateFiles $files)
    {
        $this->db = $files->db;
    }

    public function photos(string $type, int $owner, bool $archived = false): array
    {
        $rows = $this->db->fetchAllAssociative(
            "SELECT p.id, r.id AS roomId, CASE WHEN r.type='bedroom' THEN 'Bedroom ' || r.sequence ELSE COALESCE(r.display_name,p.division) END AS division, p.caption, p.alt, p.labels, p.cover, f.created, o.width, o.height, o.size
             FROM photos p JOIN files f ON f.id=p.id JOIN objects o ON o.file_id=p.id AND o.variant='original'
             LEFT JOIN photo_room pr ON pr.photo_id=p.id
             LEFT JOIN unit_room r ON r.id=pr.room_id AND r.unit_id=p.owner_id AND p.owner_type='unit'
             WHERE p.owner_type=? AND p.owner_id=? AND p.archived=? ORDER BY p.position",
            [$type, $owner, (int) $archived]
        );
        foreach ($rows as &$row) {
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

    public function upload(string $type, int $owner, int $actor, string $bytes): string
    {
        $variants = PhotoVariants::generate($bytes);

        return $this->db->transactional(function () use ($type, $owner, $actor, $variants) {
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
                'cover'=>(int) !$this->photos($type, $owner),
            ]);
            $this->files->record($id, $actor, 'upload');

            return $id;
        });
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

    public function change(string $type, int $owner, int $actor, string $id, array $input): void
    {
        $this->db->transactional(function () use ($type, $owner, $actor, $id, $input) {
            $this->lockGallery($type, $owner);
            $photo = $this->db->fetchAssociative('SELECT * FROM photos WHERE owner_type=? AND owner_id=? AND id=?', [$type,$owner,$id]);
            $action = $input['action'] ?? '';
            if (!$photo || (bool) $photo['archived'] !== ($action === 'restore')) {
                throw new NotFoundHttpException();
            }
            switch ($action) {
                case 'edit':
                    if ($type === 'unit') {
                        // Preserve unlinked legacy labels until a specific room is assigned.
                        $input['division'] = $photo['division'];
                        if (array_key_exists('roomId', $input)) {
                            $room = $input['roomId'];
                            if ($room !== null && (!is_int($room) || !$this->db->fetchOne(
                                'SELECT 1 FROM unit_room WHERE unit_id=? AND id=? AND active=1', [$owner, $room]
                            ))) {
                                throw new BadRequestHttpException('Choose a room belonging to this unit.');
                            }
                            $this->db->delete('photo_room', ['photo_id'=>$id]);
                            if ($room !== null) {
                                $this->db->insert('photo_room', ['photo_id'=>$id,'room_id'=>$room]);
                            }
                            $input['division'] = '';
                        }
                    } elseif (array_key_exists('roomId', $input)) {
                        throw new BadRequestHttpException('Unit rooms cannot be assigned to condo pictures.');
                    }
                    $changes = $this->metadata($input);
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
                case 'archive':
                    $changes = ['archived'=>1, 'cover'=>0];
                    break;
                case 'restore':
                    $changes = ['archived'=>0, 'cover'=>(int) !$this->photos($type, $owner), 'position'=>$this->nextPosition($type, $owner)];
                    break;
                default:
                    throw new BadRequestHttpException('Unknown photo action.');
            }
            $this->db->update('photos', $changes, ['id'=>$id]);
            if ($action === 'archive' && $photo['cover']) {
                $first = $this->photos($type, $owner)[0] ?? null;
                if ($first) {
                    $this->db->update('photos', ['cover'=>1], ['id'=>$first['id']]);
                }
            }
            $this->files->record($id, $actor, $action);
        });
    }

    private function metadata(array $input): array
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

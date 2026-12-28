<?php

namespace App\Service\PropertyPhotos;

use App\Service\Storage\PrivateFiles;
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final class RoomPlan
{
    private const BEDS = [
        'king'=>'King', 'queen'=>'Queen', 'double'=>'Double', 'single'=>'Single',
        'bunk'=>'Bunk', 'sofa_bed'=>'Sofa bed', 'crib'=>'Crib', 'air_mattress'=>'Air mattress',
    ];
    private readonly Connection $db;

    public function __construct(PrivateFiles $files)
    {
        $this->db = $files->db;
    }

    private function suggest(array $source): array
    {
        $type = trim($source['type'] ?? '');
        $apartment = preg_match('/^([1-9]) Bdr$/i', $type, $matches);
        $apartment = $apartment && (int)$matches[1] <= UnitLayout::MAX_BEDROOMS;
        $rooms = $apartment ? array_fill(0, (int)$matches[1], 'bedroom') : [];
        if (strcasecmp($type, 'Studio') === 0) {
            $rooms[] = 'studio';
        }
        $baths = (int)($source['baths'] ?? 0);
        if ($baths > 0 && $baths <= 50) {
            array_push($rooms, ...array_fill(0, $baths, 'bathroom'));
        }
        if ($apartment) {
            $rooms[] = 'living';
        }

        return array_map(fn ($code) => ['type'=>$code, 'customName'=>'', 'beds'=>[]], $rooms);
    }

    public function read(int $unit, array $source): array
    {
        return $this->db->transactional(function () use ($unit, $source) {
            $types = $this->db->fetchAllAssociativeIndexed('SELECT code,name,repeatable,sleep FROM room_type ORDER BY rowid');
            // Keep the studio room ID and beds even for older workspaces seeded with "Studio".
            $types['studio']['name'] = 'Sleeping Area';
            $revision = (int)$this->db->fetchOne('SELECT revision FROM room_plan WHERE unit_id=?', [$unit]);
            $rooms = $revision ? $this->db->fetchAllAssociative(
                'SELECT r.id,r.type,r.custom_name AS customName,
                    (SELECT COUNT(*) FROM photo_room WHERE room_id=r.id) AS pictures
                 FROM unit_room r WHERE unit_id=? AND active=1 ORDER BY position', [$unit]
            ) : $this->suggest($source);
            $beds = [];
            foreach ($this->db->fetchAllAssociative('SELECT b.* FROM room_bed b JOIN unit_room r ON r.id=b.room_id
                WHERE r.unit_id=? AND r.active=1 ORDER BY b.rowid', [$unit]) as $row) {
                $beds[$row['room_id']][$row['type']] = $row['quantity'];
            }
            foreach ($rooms as &$room) {
                $room['beds'] = $beds[$room['id'] ?? 0] ?? [];
            }
            unset($room);
            $config = $this->db->fetchAssociative('SELECT layout FROM unit_configuration WHERE unit_id=?', [$unit]);
            $configuration = [
                'layout'=>$config ? json_decode($config['layout'], true, 512, JSON_THROW_ON_ERROR)
                    : UnitLayout::initial($source, $rooms, (bool)$revision),
            ];
            return ['configuration'=>$configuration, 'revision'=>$revision, 'source'=>$source, 'types'=>$types, 'bedTypes'=>self::BEDS,
                'rooms'=>$this->normalize($rooms, $types)];
        });
    }

    private function normalize(array $rooms, array $types): array
    {
        $counts = $names = [];
        foreach ($rooms as $room) {
            $type = $room['type'] ?? null;
            if (!is_string($type) || !isset($types[$type]) || !is_string($room['customName'] ?? null)
                || !is_array($room['beds'] ?? null)) {
                throw new BadRequestHttpException('Invalid room details.');
            }
            $counts[$type] = ($counts[$type] ?? 0) + 1;
            if ($type === 'bedroom' && $counts[$type] > UnitLayout::MAX_BEDROOMS) {
                throw new BadRequestHttpException('A unit can have up to four bedrooms.');
            }
            if ($counts[$type] > 1 && !$types[$type]['repeatable']) {
                throw new BadRequestHttpException('This area can only be added once.');
            }
            foreach ($room['beds'] as $bed=>$qty) {
                if (!$types[$type]['sleep'] || !isset(self::BEDS[$bed]) || !is_int($qty) || $qty < 1 || $qty > 99) {
                    throw new BadRequestHttpException('Check the bed type and quantity.');
                }
            }
        }
        $sequence = [];
        foreach ($rooms as &$room) {
            $type = $room['type'];
            $room['sequence'] = $sequence[$type] = ($sequence[$type] ?? 0) + 1;
            $room['customName'] = trim($room['customName']);
            $room['name'] = $type !== 'bedroom' && $room['customName'] !== '' ? $room['customName']
                : $types[$type]['name'].($type === 'bedroom' || $counts[$type] > 1 ? ' '.$room['sequence'] : '');
            $key = mb_strtolower($room['name']);
            if (mb_strlen($key) > 100 || isset($names[$key]) || $key === 'all rooms') {
                throw new BadRequestHttpException('Use a distinct room name of up to 100 characters.');
            }
            $names[$key] = true;
        }

        return $rooms;
    }

    public function save(int $unit, array $source, array $input): array
    {
        return $this->db->transactional(function (Connection $db) use ($unit, $source, $input) {
            if (!$db->fetchOne('SELECT 1 FROM room_plan WHERE unit_id=?',[$unit])) {
                $db->insert('room_plan',['unit_id'=>$unit,'revision'=>0]);
            }
            $before = $this->read($unit, $source);
            if (($input['revision'] ?? null) !== $before['revision']) {
                throw new ConflictHttpException('Rooms changed. Reopen the unit before saving.');
            }
            $rooms = $input['rooms'] ?? null;
            if (!is_array($rooms) || !array_is_list($rooms) || count($rooms) > 100) {
                throw new BadRequestHttpException('Invalid room list.');
            }
            $existing = $before['revision'] ? array_column($before['rooms'], null, 'id') : [];
            $db->update('unit_room', ['active'=>0], ['unit_id'=>$unit]);
            foreach ($this->normalize($rooms, $before['types']) as $position=>$room) {
                $fields = ['unit_id'=>$unit,'type'=>$room['type'],'position'=>$position,'sequence'=>$room['sequence'],
                    'display_name'=>$room['name'],'custom_name'=>$room['customName'],
                    'is_primary'=>(int)($room['type'] === 'bedroom' && $room['sequence'] === 1),'active'=>1];
                $id = $room['id'] ?? null;
                foreach ($room['beds'] as $bed=>$qty) {
                    $restricted = in_array($bed, ['crib','air_mattress'], true)
                        || ($room['type'] === 'living' && $bed !== 'sofa_bed');
                    $previous = is_int($id) ? ($existing[$id]['beds'][$bed] ?? 0) : 0;
                    if ($restricted && $qty > $previous) {
                        throw new BadRequestHttpException('Choose an available bed type for this room.');
                    }
                }
                if ($id === null) {
                    $db->insert('unit_room', $fields);
                    $id = (int)$db->lastInsertId();
                } else {
                    $previousType = is_int($id) ? ($existing[$id]['type'] ?? null) : null;
                    $alternate = match ($previousType) {
                        'pool' => 'jacuzzi', 'jacuzzi' => 'pool',
                        'office' => 'office_area', 'office_area' => 'office',
                        'dining' => 'dining_area', 'dining_area' => 'dining',
                        default => null,
                    };
                    if ($previousType !== $room['type'] && $alternate !== $room['type']) {
                        throw new BadRequestHttpException('Invalid room for this unit.');
                    }
                    unset($existing[$id]);
                    $db->update('unit_room', $fields, ['id'=>$id]);
                    $db->delete('room_bed', ['room_id'=>$id]);
                }
                foreach ($room['beds'] as $type=>$qty) {
                    $db->insert('room_bed', ['room_id'=>$id,'type'=>$type,'quantity'=>$qty]);
                }
            }
            foreach ($existing as $previous) {
                if (!empty($previous['pictures'])) {
                    throw new BadRequestHttpException('Reassign all pictures, including archived ones, before removing a room.');
                }
            }
            if (array_key_exists('layout', $input)) {
                if (!is_array($input['layout'])) {
                    throw new BadRequestHttpException('Invalid configuration.');
                }
                UnitLayout::validate($input['layout'], $rooms);
                $db->executeStatement('REPLACE INTO unit_configuration (unit_id,layout) VALUES (?,?)',
                    [$unit, json_encode($input['layout'], JSON_THROW_ON_ERROR)]);
            } elseif ($db->fetchOne('SELECT 1 FROM unit_configuration WHERE unit_id=?', [$unit])) {
                throw new BadRequestHttpException('Update the layout in Configuration.');
            }
            $db->update('room_plan', ['revision'=>$before['revision'] + 1], ['unit_id'=>$unit]);
            return $this->read($unit, $source);
        });
    }
}

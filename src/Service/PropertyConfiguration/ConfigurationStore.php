<?php

declare(strict_types=1);

namespace App\Service\PropertyConfiguration;

use App\Service\PropertyPhotos\CondoAmenities;
use App\Service\PropertyPhotos\UnitLayout;
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/** MySQL configuration adapter. All saves accept a complete snapshot, never a partial patch. */
final class ConfigurationStore
{
    public const BED_TYPES = ['king','queen','single','double','bunk','sofa_bed'];

    public function __construct(private readonly Connection $db) {}

    public function unit(int $id): ?array
    {
        $rows = $this->db->fetchAllAssociative('SELECT l.*, r.id AS room_id, r.room_type, r.room_number, b.bed_type, b.quantity
            FROM unit_layout l LEFT JOIN unit_room r ON r.unit_id=l.unit_id AND r.active=1
            LEFT JOIN unit_room_bed b ON b.room_id=r.id WHERE l.unit_id=? ORDER BY r.id,b.bed_type', [$id]);
        if (!$rows) {
            return null;
        }
        $layout = array_diff_key($rows[0], array_flip(['unit_id','revision','state','room_id','room_type','room_number','bed_type','quantity']));
        $rooms = $beds = [];
        foreach ($rows as $row) {
            if ($row['room_id'] !== null) {
                $key = $row['room_type'].':'.$row['room_number'];
                $rooms[$key] = (int)$row['room_id'];
                if ($row['bed_type'] !== null) {
                    $beds[$key][$row['bed_type']] = (int)$row['quantity'];
                }
            }
        }
        return compact('layout','rooms','beds') + ['revision'=>(int)$rows[0]['revision'], 'state'=>$rows[0]['state']];
    }

    public function saveUnit(int $id, int $revision, array $layout, array $beds, bool $suggested = false): void
    {
        $layout += ['parking'=>null];
        if ($suggested && $revision !== 0) {
            throw new \InvalidArgumentException('Invalid suggestion or unknown room.');
        }
        $rooms = self::validatedRooms($layout, $beds);
        $this->db->transactional(function () use ($id,$revision,$layout,$rooms,$beds,$suggested) {
            $this->write('unit_layout', 'unit_id', $id, $revision, $layout + ['state'=>$suggested ? 'suggested' : 'configured']);
            $existing = $this->unit($id)['rooms'];
            // RoomPlan treats these changes as renames. Keep photo and description foreign keys.
            foreach (['office'=>'office_area','dining'=>'dining_area','pool'=>'jacuzzi'] as $first=>$second) {
                foreach ([$first=>$second,$second=>$first] as $from=>$to) {
                    if (isset($existing[$from.':1'], $rooms[$to.':1']) && !isset($rooms[$from.':1']) && !isset($existing[$to.':1'])) {
                        $roomId = $existing[$from.':1'];
                        $this->db->update('unit_room', ['room_type'=>$to], ['id'=>$roomId]);
                        $existing[$to.':1'] = $roomId;
                        unset($existing[$from.':1']);
                    }
                }
            }
            foreach (array_diff_key($existing, $rooms) as $roomId) {
                $this->db->update('unit_room', ['active'=>0], ['id'=>$roomId]);
            }
            foreach ($rooms as $key=>$room) {
                $roomId = $existing[$key] ?? null;
                if ($roomId === null) {
                    $this->db->insert('unit_room', ['unit_id'=>$id,'room_type'=>$room['type'],'room_number'=>$room['number'],'active'=>1]);
                    $roomId = (int)$this->db->lastInsertId();
                } else {
                    $this->db->delete('unit_room_bed', ['room_id'=>$roomId]);
                }
                foreach ($beds[$key] ?? [] as $type=>$qty) {
                    $this->db->insert('unit_room_bed', ['room_id'=>$roomId,'bed_type'=>$type,'quantity'=>$qty]);
                }
            }
        });
    }

    public static function validatedRooms(array $layout, array $beds): array
    {
        $rooms = [];
        foreach (UnitLayout::roomCounts($layout) as $type=>$count) {
            for ($number=1; $number <= $count; ++$number) {
                $rooms[$type.':'.$number] = compact('type','number');
            }
        }
        if (array_diff_key($beds, $rooms)) {
            throw new \InvalidArgumentException('Invalid suggestion or unknown room.');
        }
        foreach ($beds as $key=>$types) {
            $room = $rooms[$key]['type'];
            if (!is_array($types) || !in_array($room, ['bedroom','studio','living'], true)) {
                throw new \InvalidArgumentException('Invalid sleeping area.');
            }
            foreach ($types as $type=>$quantity) {
                if (!in_array($type, self::BED_TYPES, true) || ($room === 'living' && $type !== 'sofa_bed')
                    || !is_int($quantity) || $quantity < 1 || $quantity > 99) {
                    throw new \InvalidArgumentException('Invalid bed assignment.');
                }
            }
        }
        return $rooms;
    }

    public function condo(int $id): ?array
    {
        $rows = $this->db->fetchAllAssociative('SELECT c.revision,c.latitude,c.longitude,a.code,a.answer,a.notes
            FROM condo_configuration c LEFT JOIN condo_area a ON a.condo_id=c.condo_id WHERE c.condo_id=?', [$id]);
        if (!$rows) {
            return null;
        }
        $first = $rows[0];
        $amenities = $amenityNotes = [];
        foreach ($rows as $row) {
            $code = $row['code'];
            if ($code === null) {
                continue;
            }
            $amenities[$code] = $row['answer'] === null ? null : match ($code) {
                'parking'=>$row['answer'], 'pool','rooftopPool'=>(int)$row['answer'], default=>(bool)$row['answer'],
            };
            if ($row['notes'] !== null) {
                $amenityNotes[$code] = $row['notes'];
            }
        }
        return compact('amenities','amenityNotes') + ['revision'=>(int)$first['revision'],
            'coordinates'=>$first['latitude'] === null ? null : [(float)$first['latitude'],(float)$first['longitude']]];
    }

    public function saveCondo(int $id, int $revision, array $amenities, array $notes, ?array $coordinates): void
    {
        $settings = CondoAmenities::withNotes(CondoAmenities::validateSettings(compact('revision','amenities')), $notes);
        if ($coordinates !== null) {
            if (array_keys($coordinates) !== [0,1]) {
                throw new \InvalidArgumentException('Expected latitude and longitude.');
            }
            foreach ([90,180] as $i=>$limit) {
                $value = $coordinates[$i];
                if ((!is_float($value) && !is_int($value)) || !is_finite($value) || abs($value) > $limit) {
                    throw new \InvalidArgumentException('Invalid coordinates.');
                }
            }
        }
        $this->db->transactional(function () use ($id,$revision,$coordinates,$settings) {
            $this->write('condo_configuration', 'condo_id', $id, $revision,
                ['latitude'=>$coordinates[0] ?? null,'longitude'=>$coordinates[1] ?? null]);
            foreach (CondoAmenities::NAMES as $code=>$label) {
                if (!array_key_exists($code, $settings) && !isset($settings['_notes'][$code])) continue;
                $value = $settings[$code] ?? null;
                $answer = is_bool($value) ? (int)$value : $value;
                $note = $settings['_notes'][$code] ?? null;
                $this->db->executeStatement('INSERT INTO condo_area (condo_id,code,answer,notes) VALUES (?,?,?,?)
                    ON DUPLICATE KEY UPDATE answer=?, notes=?', [$id,$code,$answer,$note,$answer,$note]);
            }
        });
    }

    private function write(string $table, string $key, int $id, int $revision, array $data): void
    {
        $data['revision'] = $revision + 1;
        if ($revision === 0) {
            try {
                $this->db->insert($table, [$key=>$id] + $data);
                return;
            } catch (\Doctrine\DBAL\Exception\UniqueConstraintViolationException) {
                // A concurrent first save won.
            }
        } elseif ($revision > 0 && $this->db->update($table, $data, [$key=>$id,'revision'=>$revision]) === 1) {
            return;
        }
        throw new ConflictHttpException('Configuration changed. Refresh before saving.');
    }
}

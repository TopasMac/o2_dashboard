<?php

declare(strict_types=1);

namespace App\Service\Storage;

use App\Service\PropertyPhotos\CondoAmenities;
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

final class MediaMapping
{
    public function __construct(private readonly Connection $db) {}

    public function assetRow(array $p, array $rooms, string $generation, string $hash): array
    {
        $unit = $p['owner_type'] === 'unit';
        $key = $unit ? $p['room_id'] : $p['division'];
        // Retain the original division for tags and archived Exterior suggestions.
        // Neither requires an enabled condo area. Active Exterior imports configure it first.
        if (!$unit && (CondoAmenities::photoTag($key ?? '') || ($key === 'Exterior' && $p['archived']))) {
            $key = null;
        }
        $assignment = in_array($key, [null,'','Other'], true) ? null
            : $this->assignment($p['owner_type'], $p['owner_id'], $key, $rooms);
        return [
            'id'=>$p['id'],'generation'=>$generation,'unit_id'=>$unit ? $p['owner_id'] : null,
            'condo_id'=>$unit ? null : $p['owner_id'],'room_id'=>$unit ? $assignment : null,
            'area_id'=>$unit ? null : $assignment,'state'=>$p['archived'] ? 'archived' : 'ready',
            'creator'=>$p['creator'],'created_at'=>$p['created'],'original_name'=>$p['filename'],
            'original_hash'=>$hash,
        ] + array_intersect_key($p, array_flip(['position','cover','tour_position','tour_cover','division',
            'caption','caption_es','alt','alt_es','labels','recommendation']));
    }

    public function assignment(string $type, int $owner, int|string $key, array $rooms): int
    {
        if ($type === 'unit') {
            $room = $rooms[$key] ?? null;
            if (!$room || !$room['active'] || $room['unit_id'] !== $owner) throw new \LogicException('Invalid source room.');
            $id = $this->db->fetchOne('SELECT id FROM unit_room WHERE active=1 AND unit_id=? AND room_type=? AND room_number=? FOR SHARE',
                [$owner,$room['type'],$room['sequence']]);
        } elseif ($type === 'condo' && ($code = array_search($key, CondoAmenities::NAMES, true)) !== false) {
            $id = $this->db->fetchOne('SELECT id FROM condo_area WHERE condo_id=? AND code=? FOR SHARE', [$owner,$code]);
        }
        if (empty($id)) throw new BadRequestHttpException('Choose a configured area or leave the photo unassigned.');
        return (int)$id;
    }

}

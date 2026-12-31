<?php

declare(strict_types=1);

namespace App\Service\PropertyPhotos;

use App\Service\Storage\PrivateFiles;
use Doctrine\ORM\EntityManagerInterface;

/** Desktop directory. Batch the linked records and never fetch image bytes. */
final class CondoTableSummary
{
    public function __construct(private PrivateFiles $files, private EntityManagerInterface $em, private PropertyWarnings $warnings) {}

    public function read(): array
    {
        $main = $this->em->getConnection();
        $result = $this->warnings->summary('condo');
        foreach ($result as $id=>$warning) {
            $result[$id] += ['units'=>[], 'contacts'=>[], 'photoCount'=>0, 'thumbnail'=>null, 'adjustments'=>null];
        }
        $active = $archived = $rank = [];
        // The first upload also gets a cover flag. Only a saved cover action outranks Exterior.
        foreach ($this->files->db->iterateAssociative("SELECT p.id,p.owner_id,p.archived,p.division,p.cover,a.settings,
            EXISTS(SELECT 1 FROM file_events e WHERE e.file_id=p.id AND e.action='cover') AS chosen
            FROM photos p JOIN objects o ON o.file_id=p.id AND o.variant='original'
            LEFT JOIN photo_adjustments a ON a.photo_id=p.id
            WHERE p.owner_type='condo' ORDER BY p.owner_id,p.position,p.id") as $photo) {
            $id = $photo['owner_id'];
            if (!isset($result[$id])) continue;
            if ($photo['archived']) {
                $archived[$id][] = $photo['id'];
                continue;
            }
            $active[$id][] = $photo['id'];
            ++$result[$id]['photoCount'];
            $priority = $photo['cover'] && $photo['chosen'] ? 1 : ($photo['division'] === 'Exterior' ? 2 : 3);
            if ($priority < ($rank[$id] ?? 4)) {
                $rank[$id] = $priority;
                $result[$id]['thumbnail'] = $photo['id'];
                $result[$id]['adjustments'] = json_decode($photo['settings'] ?? 'null', true, 4, JSON_THROW_ON_ERROR);
            }
        }
        foreach ($main->iterateAssociative("SELECT u.id,u.condo_id,u.unit_number,u.unit_name,g.checks_json
            FROM unit u LEFT JOIN unit_listing_guide g ON g.unit_id=u.id
            WHERE u.date_ended IS NULL AND LOWER(COALESCE(u.status,'')) NOT IN ('inactive','onboarding','alor','internal')") as $unit) {
            $id = $unit['condo_id'];
            if (!isset($result[$id])) continue;
            $checks = json_decode($unit['checks_json'] ?? '{}', true, 8, JSON_THROW_ON_ERROR);
            $result[$id]['units'][] = ['id'=>(int) $unit['id'], 'unitNumber'=>$unit['unit_number'], 'unitName'=>$unit['unit_name'],
                'updates'=>self::updates($checks, $active[$id] ?? [], $archived[$id] ?? [])];
        }
        foreach ($main->iterateAssociative("SELECT condo_name_id,id,name,department,email,phone,notes FROM condo_contact
            ORDER BY position IS NULL,position,CASE WHEN LOWER(TRIM(department)) IN ('admin','administration','administración','administracion')
            THEN 0 ELSE 1 END,department,name,id") as $contact) {
            $id = $contact['condo_name_id'];
            unset($contact['condo_name_id']);
            if (isset($result[$id])) $result[$id]['contacts'][] = $contact;
        }
        return $result;
    }

    private static function updates(array $checks, array $active, array $archived): string
    {
        if (!empty($checks['review:cover']) || !empty($checks['review:first'])) return 'pending';
        foreach ($archived as $id) {
            if (!empty($checks["photo:$id:0"]) || !empty($checks["cover:$id:0"])) return 'pending';
        }
        foreach ($active as $id) {
            if (empty($checks["photo:$id:0"]) || empty($checks["photo:$id:1"])
                || (!empty($checks["cover:$id:0"]) && empty($checks["cover:$id:1"]))) {
                return !empty($checks['photos:ready']) ? 'pending' : 'initial';
            }
        }
        return $active || !empty($checks['photos:ready']) ? 'current' : 'initial';
    }
}

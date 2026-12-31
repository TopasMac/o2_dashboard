<?php

declare(strict_types=1);

namespace App\Service\PropertyPhotos;

use App\Service\ICal\UnitSyncReceipt;
use App\Service\Storage\PrivateFiles;
use Doctrine\ORM\EntityManagerInterface;

/** Batch metadata only. Never load image bytes or return draft text, calendar URLs or credentials. */
final class UnitTableSummary
{
    public function __construct(private PrivateFiles $files, private EntityManagerInterface $em, private UnitSyncReceipt $receipts) {}

    public function read(): array
    {
        $db = $this->files->db;
        $main = $this->em->getConnection();
        $internal = $sharedChoices = $private = $shared = $eligible = $assigned = $saved = [];
        $adjustments = [];
        foreach ($db->iterateAssociative("SELECT p.id,p.owner_type,p.owner_id,p.division,p.labels,r.id AS room_id,g.recommendation,a.settings
            FROM photos p JOIN objects o ON o.file_id=p.id AND o.variant='original'
            LEFT JOIN photo_room pr ON pr.photo_id=p.id
            LEFT JOIN unit_room r ON r.id=pr.room_id AND r.unit_id=p.owner_id
            LEFT JOIN photo_adjustments a ON a.photo_id=p.id
            LEFT JOIN photo_guide g ON g.photo_id=p.id
            WHERE p.archived=0 ORDER BY p.owner_type,p.owner_id,p.position") as $photo) {
            $owner = $photo['owner_id'];
            $id = $photo['id'];
            if ($photo['settings']) $adjustments[$id] = $photo['settings'];
            $division = trim((string) $photo['division']);
            $allocated = !in_array(strtolower($division), ['', 'unassigned', 'archived'], true);
            if ($photo['owner_type'] === 'condo') {
                if ($allocated) $sharedChoices[$owner][$id] = true;
                $shared[$owner][] = ['id'=>$id, 'type'=>'condo', 'division'=>$allocated ? $division : 'Other',
                    'recommendation'=>json_decode($photo['recommendation'] ?? 'null', true)];
                $assigned[$id] = true;
            } else {
                $private[$owner][$id] = true;
                if (in_array('Airbnb', json_decode($photo['labels'], true, 8, JSON_THROW_ON_ERROR), true)) {
                    $eligible[$owner][$id] = true;
                    if ($allocated || $photo['room_id']) $assigned[$id] = true;
                }
            }
        }
        foreach ($shared as $owner=>$photos) $shared[$owner] = AirbnbPackage::sharedIds(['active'=>$photos]);
        foreach ($db->iterateAssociative("SELECT unit_id,file_id,main,channel FROM picture_channels WHERE channel IN ('Airbnb','Internal') ORDER BY position,file_id") as $row) {
            if ($row['channel'] === 'Internal') {
                $internal[$row['unit_id']][$row['file_id']] = (bool) $row['main'];
            } else {
                $saved[$row['unit_id']][$row['file_id']] = (bool) $row['main'];
            }
        }

        $checks = $main->fetchAllKeyValue('SELECT unit_id,checks_json FROM unit_listing_guide');
        $drafts = $branded = [];
        foreach ($main->iterateAssociative("SELECT scope_key,
            CASE WHEN scope_key LIKE 'cover-%' THEN LENGTH(JSON_EXTRACT(payload, '$.layer')) ELSE 0 END AS artwork,
            CASE WHEN scope_key LIKE 'checklist:%' THEN payload ELSE NULL END AS tasks FROM airbnb_listing_draft
            WHERE scope_key LIKE 'checklist:%' OR scope_key LIKE 'cover-%'") as $row) {
            if (str_starts_with($row['scope_key'], 'cover-')) {
                $branded[substr($row['scope_key'], 6)] = $row['artwork'] > 0;
            } else {
                $value = json_decode($row['tasks'], true, 64, JSON_THROW_ON_ERROR);
                $tasks = [];
                foreach (['availability','outbound','messages','hosts','pricing'] as $key) {
                    if (($value[$key] ?? false) === true) $tasks[$key] = true;
                }
                if (is_numeric($value['cleaning'] ?? null)) $tasks['cleaning'] = $value['cleaning'];
                $drafts[substr($row['scope_key'], 10)] = $tasks;
            }
        }
        $result = [];
        foreach ($main->iterateAssociative('SELECT id,condo_id,private_ical_enabled,airbnb_ical,
            LENGTH(TRIM(ical_export_token)) AS token_length,LENGTH(TRIM(common_area_code)) AS has_code FROM unit') as $row) {
            $id = $row['id'];
            $feed = trim((string) $row['airbnb_ical']);
            $channel = UnitPictures::channel($saved[$id] ?? [], $eligible[$id] ?? [], $shared[$row['condo_id']] ?? []);
            $cover = $channel['main'];
            $own = $private[$id] ?? [];
            $choices = $own + ($sharedChoices[$row['condo_id']] ?? []);
            $order = UnitPictures::channel($internal[$id] ?? [], $choices, [])['order'];
            [$thumbnail] = UnitPictures::thumbnail($order, $internal[$id] ?? [], $own, $cover);
            $ids = array_values(array_filter($channel['order'], static fn ($key) => isset($assigned[$key])));
            $result[$id] = [
                'thumbnail'=>$thumbnail,
                'thumbnailCondoId'=>$thumbnail && !isset($own[$thumbnail]) ? (int) $row['condo_id'] : null,
                'thumbnailAdjustments'=>json_decode($adjustments[$thumbnail] ?? 'null', true, 4, JSON_THROW_ON_ERROR),
                'photoIds'=>$ids, 'main'=>isset($assigned[$cover]) ? $cover : ($ids[0] ?? null),
                'checks'=>json_decode($checks[$id] ?? '{}', true, 8, JSON_THROW_ON_ERROR),
                'saved'=>$drafts[$id] ?? [], 'branded'=>$branded[$id] ?? false,
                'hasCommonAreaCode'=>(bool) $row['has_code'],
                'setup'=>['private_ical_enabled'=>(bool) $row['private_ical_enabled'], 'airbnb_ical'=>$feed !== '',
                    'last_success'=>(bool) $this->receipts->lastSuccess((int) $id, $feed), 'export_ready'=>(bool) $row['token_length']],
            ];
        }
        return $result;
    }
}

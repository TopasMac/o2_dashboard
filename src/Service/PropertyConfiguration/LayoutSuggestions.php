<?php

declare(strict_types=1);

namespace App\Service\PropertyConfiguration;

use App\Service\PropertyPhotos\UnitLayout;
use Doctrine\DBAL\Connection;

final class LayoutSuggestions
{
    public function __construct(private readonly Connection $db, private readonly ConfigurationStore $store) {}

    /** Explicit maintenance operation. No startup, migration or HTTP caller. */
    public function run(bool $apply = false, ?callable $onPlan = null): array
    {
        return $this->db->transactional(function () use ($apply,$onPlan) {
            $report = ['eligible'=>[], 'skipped'=>[], 'review'=>[]];
            $rows = $this->db->fetchAllAssociative("SELECT u.id,u.type,u.baths,u.pax,u.beds,u.bed_config
                FROM unit u LEFT JOIN unit_layout l ON l.unit_id=u.id
                WHERE u.date_ended IS NULL AND u.status='Active' AND l.unit_id IS NULL ORDER BY u.id".($apply ? ' FOR UPDATE' : ''));
            foreach ($rows as $row) {
                $id = (int)$row['id'];
                $plan = self::plan($row);
                if ($plan === null) {
                    $report['skipped'][] = $id;
                    continue;
                }
                if ($onPlan) $onPlan($id,$plan);
                $report['eligible'][] = $id;
                if ($plan['review']) {
                    $report['review'][$id] = $plan['review'];
                }
                if ($apply) {
                    $this->store->saveUnit($id, 0, $plan['layout'], $plan['beds'], true);
                }
            }
            return $report;
        });
    }

    public static function plan(array $row): ?array
    {
        $type = trim((string)$row['type']);
        if (strcasecmp($type, 'studio') === 0) {
            $count = 0;
        } elseif (preg_match('/^([1-4])\s*Bdr$/iD', $type, $matches)) {
            $count = (int)$matches[1];
        } else {
            return null;
        }
        $layout = UnitLayout::initial([], [], false);
        $layout['bedroom'] = $count;
        $layout['parking'] = null;
        $review = [];
        foreach (['pax'=>['pax',1,999], 'baths'=>['bathroom',0,50]] as $field=>[$key,$min,$max]) {
            $value = filter_var($row[$field], FILTER_VALIDATE_INT);
            if ($value === false || $value < $min || $value > $max) {
                $review[] = $field;
            } else {
                $layout[$key] = $value;
            }
        }
        $beds = [];
        $items = json_decode($row['bed_config'] ?? 'null', true);
        $types = [];
        if ($count <= 1 && is_array($items) && array_is_list($items)) {
            foreach ($items as $item) {
                $code = $item['type'] ?? null;
                $qty = $item['count'] ?? null;
                if (!in_array($code, ConfigurationStore::BED_TYPES, true) || $code === 'sofa_bed'
                    || !is_int($qty) || $qty < 1 || ($types[$code] ?? 0) + $qty > 99) {
                    $types = [];
                    break;
                }
                $types[$code] = ($types[$code] ?? 0) + $qty;
            }
        }
        if ($types && array_sum($types) === (int)$row['beds']) {
            $beds[$count ? 'bedroom:1' : 'studio:1'] = $types;
        } else {
            $review[] = 'beds';
        }
        return compact('layout','beds','review');
    }
}

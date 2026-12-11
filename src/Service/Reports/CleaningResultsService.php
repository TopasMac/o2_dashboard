<?php

declare(strict_types=1);

namespace App\Service\Reports;

use App\Service\HKReconcileService;
use Doctrine\DBAL\Connection;

/** Uses reconciliation's source records and financial rules, without requiring generated transactions. */
final class CleaningResultsService
{
    public function __construct(private readonly HKReconcileService $reconciliation, private readonly Connection $db, private readonly HKMonthlySummaryService $summary)
    {
    }

    public function getMonth(int $year, int $month, string $city = 'Playa del Carmen'): array
    {
        $period = sprintf('%04d-%02d', $year, $month);
        $view = $this->reconciliation->getMonthView($period, $city, true);
        $balances = [7 => 0.0, 8 => 0.0, 13 => 0.0];
        $counts = [7 => 0, 8 => 0, 13 => 0];
        $warnings = ['done_unreported' => 0, 'pending' => 0, 'jobs_done_unallocated' => 0, 'jobs_pending' => 0];
        $usesServiceJobs = $period >= '2026-12';
        foreach ($view['rows'] as $row) {
            if (self::isAlor($row)) continue;
            if ($usesServiceJobs && strtolower(trim((string) ($row['cleaning_type'] ?? ''))) !== 'checkout' && strtolower(trim((string) ($row['cleaning_type'] ?? ''))) !== 'owner') {
                continue;
            }
            $status = strtolower(trim((string) ($row['status'] ?? '')));
            if ($status === 'cancelled') {
                continue;
            }
            if (strtolower(trim((string) ($row['report_status'] ?? ''))) === 'reported') {
                $category = in_array(strtolower(trim((string) ($row['cleaning_type'] ?? ''))), ['checkout', 'owner'], true) ? 7 : 8;
                $balances[$category] += (float) $row['charged_cost'] - (float) $row['total_cost'];
                ++$counts[$category];
            } elseif ($status === 'done') {
                ++$warnings['done_unreported'];
            } else {
                ++$warnings['pending'];
            }
        }

        // Separate linen charges linked to reported cleanings are additional to the cleaning itself.
        $start = new \DateTimeImmutable($period . '-01');
        $extras = $usesServiceJobs ? [] : $this->db->fetchAllAssociative(<<<'SQL'
            SELECT hk.category_id, COUNT(*) AS count,
                   SUM(COALESCE(hk.charged, 0) - COALESCE(hk.paid, 0)) AS balance
            FROM hktransactions hk
            INNER JOIN hk_cleanings hc ON hc.id = hk.hk_cleaning_id
            LEFT JOIN unit u ON u.id = hk.unit_id
            LEFT JOIN unit cleaning_unit ON cleaning_unit.id = hc.unit_id
            WHERE LOWER(TRIM(COALESCE(u.status, ''))) <> 'alor'
              AND LOWER(TRIM(COALESCE(cleaning_unit.status, ''))) <> 'alor'
              AND hk.date >= :start AND hk.date < :end
              AND LOWER(TRIM(COALESCE(u.city, hk.city, ''))) = :city
              AND hk.category_id = 13
              AND LOWER(TRIM(COALESCE(hc.report_status, ''))) = 'reported'
              AND LOWER(TRIM(COALESCE(hc.status, ''))) <> 'cancelled'
            GROUP BY hk.category_id
        SQL, ['start' => $start->format('Y-m-d'), 'end' => $start->modify('+1 month')->format('Y-m-d'), 'city' => strtolower(trim($city))]);
        foreach ($extras as $row) {
            $category = (int) $row['category_id'];
            $balances[$category] += (float) $row['balance'];
            $counts[$category] += (int) $row['count'];
        }
        if ($usesServiceJobs) {
            // Financial totals follow allocation month; count jobs once even with multiple lines.
            $jobs = $this->db->fetchAllAssociative(<<<'SQL'
                SELECT job.category_id, COUNT(DISTINCT job.id) AS count,
                       SUM(COALESCE(hk.charged, 0) - COALESCE(hk.paid, 0)) AS balance
                FROM service_job job
                INNER JOIN unit u ON u.id = job.unit_id
                INNER JOIN hktransactions hk ON hk.service_job_id = job.id AND hk.unit_id = job.unit_id
                WHERE LOWER(TRIM(u.city)) = :city
                  AND LOWER(TRIM(COALESCE(u.status, ''))) <> 'alor'
                  AND job.category_id IN (8, 13) AND job.status = 'done'
                  AND job.scheduled_date >= '2026-12-01'
                  AND hk.date >= :start AND hk.date < :end
                GROUP BY job.category_id
            SQL, ['start' => $start->format('Y-m-d'), 'end' => $start->modify('+1 month')->format('Y-m-d'), 'city' => strtolower(trim($city))]);
            foreach ($jobs as $row) {
                $category = (int) $row['category_id'];
                $balances[$category] += (float) $row['balance'];
                $counts[$category] += (int) $row['count'];
            }
        }
        $warnings = array_replace($warnings, $this->summary->getServiceJobReviewCountsByMonth($year, $month, $city, financialResults: true));
        $balances = array_map(static fn (float $value): float => round($value, 2), $balances);
        return ['categories' => $balances, 'counts' => $counts, 'result' => round(array_sum($balances), 2), 'warnings' => $warnings];
    }
    /** Category-card figures use the same reservation-aware, owner-placeholder-safe reconciliation rows. */
    public function getTotalsByType(int $year, int $month, ?string $city = null, ?array &$details = null): array
    {
        $start = new \DateTimeImmutable(sprintf('%04d-%02d-01', $year, $month));
        $period = $start->format('Y-m');
        $params = ['start' => $start->format('Y-m-d'), 'end' => $start->modify('+1 month')->format('Y-m-d')];
        $cities = $city !== null ? [$city] : $this->db->fetchFirstColumn(<<<'SQL'
            SELECT DISTINCT COALESCE(u.city, hc.city) FROM hk_cleanings hc
            LEFT JOIN unit u ON u.id = hc.unit_id
            WHERE hc.checkout_date >= :start AND hc.checkout_date < :end
        SQL, $params);
        $totals = [];
        foreach (['checkout', 'owner', 'mid_stay', 'refresh', 'extra'] as $key) {
            $totals[$key] = 0.0;
            $totals[$key . '_paid'] = 0.0;
        }
        $today = (new \DateTimeImmutable('today', new \DateTimeZone('America/Cancun')))->format('Y-m-d');
        foreach (array_filter($cities) as $viewCity) {
            foreach ($this->reconciliation->getMonthView($period, $viewCity, true)['rows'] as $row) {
                if (self::isAlor($row)) continue;
                if ($details !== null && $row['report_status'] !== 'reported'
                    && ($row['status'] === 'done' || (in_array($row['status'], ['pending','scheduled'], true) && $row['service_date'] <= $today))) {
                    $details['warnings'][$row['id']] = [
                        'id'=>$row['id'], 'date'=>$row['service_date'], 'city'=>$row['city'], 'unit_name'=>$row['unit_name'],
                        'description'=>$row['cleaning_type'], 'assigned_to_id'=>$row['assigned_to_id'] ?? null, 'status'=>$row['status'] === 'done' ? 'done' : 'pending', 'report_status'=>$row['report_status'],
                    ];
                }
                if (strtolower(trim((string) $row['status'])) === 'cancelled'
                    || strtolower(trim((string) $row['report_status'])) !== 'reported') continue;
                $type = strtolower(trim((string) $row['cleaning_type']));
                if ($period >= '2026-12' && !in_array($type, ['checkout', 'owner'], true)) continue;
                $key = match ($type) {
                    'checkout' => 'checkout', 'owner' => 'owner',
                    'mid-stay', 'midstay' => 'mid_stay', 'refresh' => 'refresh', default => 'extra',
                };
                if ($details !== null) {
                    $details['cleanings'][] = [
                        'id'=>$row['id'], 'source'=>'cleaning', 'category'=>in_array($key, ['checkout','owner'], true) ? 'Limpiezas' : 'Limpiezas Extra',
                        'description'=>$row['cleaning_type'], 'city'=>$row['city'], 'date'=>$row['service_date'], 'unit_name'=>$row['unit_name'],
                        'charged'=>$row['charged_cost'], 'paid'=>$row['total_cost'], 'cost_centre'=>$row['cost_centre'], 'allocation_target'=>$row['bill_to'],
                    ];
                }
                $totals[$key] += (float) $row['charged_cost'];
                $totals[$key . '_paid'] += (float) $row['total_cost'];
            }
        }
        if (!empty($details['warnings'])) {
            $employeeIds = array_filter(array_unique(array_column($details['warnings'], 'assigned_to_id')));
            $names = $employeeIds ? $this->db->fetchAllKeyValue(
                'SELECT id, short_name FROM employee WHERE id IN (?)',
                [array_values($employeeIds)], [\Doctrine\DBAL\ArrayParameterType::INTEGER]
            ) : [];
            foreach ($details['warnings'] as &$warning) {
                $warning['assignee'] = $names[$warning['assigned_to_id']] ?? null;
            }
            unset($warning);
        }
        if ($period >= '2026-12') {
            $cityFilter = $city !== null ? ' AND LOWER(TRIM(u.city)) = :city' : '';
            if ($city !== null) $params['city'] = strtolower(trim($city));
            $selection = $details === null
                ? 'SUM(COALESCE(hk.charged, 0)) AS charged, SUM(COALESCE(hk.paid, 0)) AS paid'
                : 'hk.id, hk.service_job_id, hk.date, hk.cost_centre, hk.allocation_target, hk.description, hk.charged, hk.paid, u.unit_name';
            $extraRows = $this->db->fetchAllAssociative(<<<SQL
                SELECT {$selection}
                FROM hktransactions hk INNER JOIN service_job job ON job.id = hk.service_job_id
                INNER JOIN unit u ON u.id = job.unit_id
                WHERE LOWER(TRIM(COALESCE(u.status, ''))) <> 'alor'
                  AND job.category_id = 8 AND job.status = 'done' AND hk.unit_id = job.unit_id
                  AND job.scheduled_date >= '2026-12-01' AND hk.date >= :start AND hk.date < :end
            SQL . $cityFilter, $params);
            if ($details !== null) $details['extraJobs'] = $extraRows;
            $jobTotals = ['charged'=>array_sum(array_column($extraRows, 'charged')), 'paid'=>array_sum(array_column($extraRows, 'paid'))];
            $totals['extra'] += (float) ($jobTotals['charged'] ?? 0);
            $totals['extra_paid'] += (float) ($jobTotals['paid'] ?? 0);
        }
        return array_map(static fn (float $value): float => round($value, 2), $totals);
    }
    /** Headline totals mirror the category card: canonical cleanings plus other transaction categories. HR is added separately. */
    public static function getFinancialTotals(array $rows, array $cleanings, string $period): array
    {
        $charged = $paid = 0.0;
        foreach ($cleanings as $key => $amount) {
            if (str_ends_with($key, '_paid')) $paid += (float) $amount;
            else $charged += (float) $amount;
        }
        foreach ($rows as $row) {
            if (self::financialTransactionCategory($row, $period) === null) continue;
            $charged += (float) ($row['charged'] ?? 0);
            $paid += (float) ($row['paid'] ?? 0);
        }
        return ['charged' => round($charged, 2), 'paid' => round($paid, 2), 'balance' => round($charged - $paid, 2)];
    }

    private static function isAlor(array $row): bool
    {
        return strtolower(trim((string) ($row['unit_status'] ?? ''))) === 'alor';
    }

    public static function financialTransactionCategory(array $row, string $period): ?int
    {
        if (self::isAlor($row)) return null;
        $category = (int) ($row['category_id'] ?? 0);
        if ($period >= '2026-12' && in_array((int) ($row['service_job_category_id'] ?? 0), [8,13], true)) {
            if (($row['service_job_status'] ?? '') !== 'done') return null;
            $category = (int) $row['service_job_category_id'];
        }
        if (in_array($category, [7,8,14], true)) return null;
        return $category;
    }
}

<?php

namespace App\Service\Reports;

use Doctrine\DBAL\Connection;
use App\Service\Reports\BookingMonthSliceMetricsService;
use DateTimeImmutable;
use DateTimeZone;

/**
 * Lightweight service to expose a simple monthly snapshot for the frontend.
 * It returns two flat lists: bookings overlapping the month, and all month slices for that yearMonth.
 */
class O2MonthlySummaryService
{
    private Connection $db;
    private BookingMonthSliceMetricsService $metrics;

    public function __construct(
        Connection $db,
        BookingMonthSliceMetricsService $metrics
    ) {
        $this->db = $db;
        $this->metrics = $metrics;
    }

    public function setCancellationCommissionChecked(int $id, bool $checked): bool
    {
        $eligible = "id = :id AND LOWER(TRIM(status)) IN ('canceled', 'cancelled') AND payout <> 0
            AND NOT EXISTS (SELECT 1 FROM unit u WHERE u.id = all_bookings.unit_id AND LOWER(TRIM(u.status)) = 'alor')";
        $changed = $this->db->executeStatement(
            "UPDATE all_bookings SET cancellation_commission_checked = :checked WHERE $eligible",
            ['id' => $id, 'checked' => (int) $checked]
        );
        return $changed > 0 || (bool) $this->db->fetchOne("SELECT 1 FROM all_bookings WHERE $eligible AND cancellation_commission_checked = :checked", ['id' => $id, 'checked' => (int) $checked]);
    }

    /** Read-only review of retained or stale amounts; these can be legitimate cancellation fees. */
    public function getCancelledBookingsWithAmounts(int $year, int $month): array
    {
        if ($month < 1 || $month > 12) throw new \InvalidArgumentException('Month must be 1..12');
        $start = new DateTimeImmutable(sprintf('%04d-%02d-01', $year, $month));
        return $this->db->fetchAllAssociative(<<<'SQL'
            SELECT b.id, COALESCE(u.unit_name, b.unit_name) AS unit_name,
                   b.confirmation_code, b.guest_name, b.check_in, b.check_out,
                   b.cancellation_commission_checked, b.payout, b.cleaning_fee, b.tax_amount, b.net_payout,
                   b.commission_value, b.commission_base, b.client_income, b.o2_total, b.room_fee
            FROM all_bookings b
            LEFT JOIN unit u ON u.id = b.unit_id
            WHERE LOWER(TRIM(COALESCE(b.status, ''))) IN ('cancelled', 'canceled')
              AND LOWER(TRIM(COALESCE(u.status, ''))) <> 'alor'
              AND b.payout <> 0
              AND ((b.check_in < :end AND b.check_out > :start) OR EXISTS (
                  SELECT 1 FROM booking_month_slice s WHERE s.booking_id = b.id AND s.year_month = :month
              ))
            ORDER BY b.check_in ASC, b.id ASC
        SQL, ['start' => $start->format('Y-m-d'), 'end' => $start->modify('+1 month')->format('Y-m-d'), 'month' => $start->format('Y-m')]);
    }

    /**
     * @return array{
     *   year:int,
     *   month:int,
     *   yearMonth:string,
     *   window:{start:string,end:string},
     *   bookings:list<array{id:int,unit_name:string,unit_id:int,source:string,city:string,guests:int,check_in:string,check_out:string}>,
     *   slices:list<array{id:int,booking_id:int,unit_id:int,year_month:string,room_fee_in_month:float,o2_commission_in_month:float,net_payout_in_month:float,owner_payout_in_month:float}>,
     *   commissionByUnit:list<array{unit_id:int|null,unit_name:string|null,city:string|null,o2_commission:float}>,
     *   commissionByCity:list<array{city:string|null,o2_commission:float}>,
     *   commissionBySource:list<array{source:string|null,o2_commission:float}>,
     *   commissionBySourceCity:list<array{city:string|null,source:string|null,o2_commission:float}>,
     *   payoutByCity:list<array{city:string|null,net_payout:float,owner_payout:float}>,
     *   payoutTotals:array{net_payout:float,owner_payout:float},
     *   transactions:list<array{id:int,category_id:int,cost_centre:string,type:string,description:string,amount:float,category_name:string}>,
     *   employeeLedger:list<array{
     *     id:int,
     *     employee_id:int|null,
     *     employee_shortname:string|null,
     *     type:string,
     *     amount:float,
     *     period_start:string,
     *     period_end:string,
     *     division:string|null,
     *     city:string|null,
     *     cost_centre:string|null
     *   }>,
     *   count:array{bookings:int,slices:int}
     * }
     */
    public function getMonthlySummary(int $year, int $month, array $options = []): array
    {
        // Bound month to a safe range
        if ($month < 1 || $month > 12) {
            throw new \InvalidArgumentException('Month must be 1..12');
        }

        $tz = new DateTimeZone('UTC');
        $start = new DateTimeImmutable(sprintf('%04d-%02d-01 00:00:00', $year, $month), $tz);
        $end = $start->modify('last day of this month')->setTime(23, 59, 59);
        $yearMonth = $start->format('Y-m');

        $includeBookings = (bool)($options['includeBookings'] ?? false);

        // BOOKINGS overlapping the month window (optional; can be large)
        $bookings = [];
        if ($includeBookings) {
            $bookingsSql = <<<SQL
                SELECT
                    `id`,
                    `unit_name`,
                    `unit_id`,
                    `source`,
                    `city`,
                    `guests`,
                    DATE_FORMAT(`check_in`, '%Y-%m-%d')   AS `check_in`,
                    DATE_FORMAT(`check_out`, '%Y-%m-%d')  AS `check_out`
                FROM `all_bookings`
                WHERE `check_in` <= :end AND `check_out` >= :start
                  AND NOT EXISTS (SELECT 1 FROM unit u WHERE u.id = all_bookings.unit_id AND LOWER(TRIM(u.status)) = 'alor')
                ORDER BY `check_in` ASC, `id` ASC
            SQL;

            $bookings = $this->db->fetchAllAssociative($bookingsSql, [
                'start' => $start->format('Y-m-d H:i:s'),
                'end'   => $end->format('Y-m-d H:i:s'),
            ]);
        }

        // MONTH SLICES for the exact year-month
        $sliceScope = FinancialResultsUnitScope::SLICE;
        $slicesSql = <<<SQL
            SELECT
                `id`,
                `booking_id`,
                `unit_id`,
                `year_month`,
                `room_fee_in_month`,
                `o2_commission_in_month`,
                `net_payout_in_month`,
                `owner_payout_in_month`
            FROM `booking_month_slice` bms
            WHERE `year_month` = :yearMonth AND $sliceScope
            ORDER BY `id` ASC
        SQL;

        $slices = $this->db->fetchAllAssociative($slicesSql, [
            'yearMonth' => $yearMonth,
        ]);

        // COMMISSIONS + PAYOUTS via shared metrics service
        $commissionByUnit = $this->metrics->getCommissionByUnit($yearMonth, true);
        $commissionByCity = $this->metrics->getCommissionByCity($yearMonth, true);
        $commissionBySource = $this->metrics->getCommissionBySource($yearMonth, true);
        $commissionBySourceCity = $this->metrics->getCommissionBySourceCity($yearMonth, true);

        $payoutByCity = $this->metrics->getPayoutByCity($yearMonth, financialResults: true);
        $payoutTotals = $this->metrics->getPayoutTotals($yearMonth, financialResults: true);

        // A compact structure for the UI: per-city units list like
        // [ { city: 'Playa del Carmen', units: [ {unit_id, unit_name, amount}, ... ] }, ... ]
        // Keeps `commissionByUnit` intact for other consumers.
        $commissionByCityUnits = [];
        $commissionTotals = [
            'overall' => 0.0,
            'byCity' => [],
        ];

        foreach ($commissionByUnit as $row) {
            $city = (string)($row['city'] ?? '');
            $cityKey = $city !== '' ? $city : 'Unknown';

            $unitId = isset($row['unit_id']) ? (int)$row['unit_id'] : null;
            $unitName = (string)($row['unit_name'] ?? '');
            $amount = isset($row['o2_commission']) ? (float)$row['o2_commission'] : 0.0;

            if (!isset($commissionByCityUnits[$cityKey])) {
                $commissionByCityUnits[$cityKey] = [
                    'city' => $cityKey,
                    'units' => [],
                ];
            }

            $commissionByCityUnits[$cityKey]['units'][] = [
                'unit_id' => $unitId,
                'unit_name' => $unitName,
                'amount' => $amount,
            ];

            $commissionTotals['overall'] += $amount;
            if (!isset($commissionTotals['byCity'][$cityKey])) {
                $commissionTotals['byCity'][$cityKey] = 0.0;
            }
            $commissionTotals['byCity'][$cityKey] += $amount;
        }

        // sort units within each city by unit_name (stable UI ordering)
        foreach ($commissionByCityUnits as &$bucket) {
            usort($bucket['units'], static function (array $a, array $b): int {
                return strcmp((string)($a['unit_name'] ?? ''), (string)($b['unit_name'] ?? ''));
            });
        }
        unset($bucket);

        // convert map to list ordered by city
        $commissionByCityUnits = array_values($commissionByCityUnits);
        usort($commissionByCityUnits, static function (array $a, array $b): int {
            return strcmp((string)($a['city'] ?? ''), (string)($b['city'] ?? ''));
        });

        // round totals for consistent API output
        $commissionTotals['overall'] = round((float)$commissionTotals['overall'], 2);
        foreach ($commissionTotals['byCity'] as $k => $v) {
            $commissionTotals['byCity'][$k] = round((float)$v, 2);
        }

        // TRANSACTIONS for the exact year-month
        $editorColumns = '';
        $editorJoins = '';
        if ($options['includeTransactionEditors'] ?? false) {
            $editorColumns = <<<'SQL'
                COALESCE(sh.job_id, hk.service_job_id) AS serviceJobId,
                CASE WHEN sh.id IS NOT NULL THEN CONCAT('shuttle-', sh.id) ELSE hk.id END AS allocationId,
                hk.id AS hkTransactionId,
            SQL;
            $editorJoins = <<<'SQL'
            LEFT JOIN shuttle_allocation sh ON sh.posting_id = t.id
            LEFT JOIN hktransactions hk ON hk.owners2_expense_id = t.id
            SQL;
        }
        $transactionsSql = <<<SQL
            SELECT
                t.`id`,
                t.`category_id`,
                t.`cost_centre`,
                t.`type`,
                t.`description`,
                t.`amount`,
                DATE_FORMAT(t.`date`, '%Y-%m-%d') AS `date`,
                {$editorColumns}
                c.`name` AS category_name
            FROM `o2transactions` t
            LEFT JOIN `transaction_category` c ON t.`category_id` = c.`id`
            {$editorJoins}
            WHERE DATE_FORMAT(t.`date`, '%Y-%m') = :yearMonth
              AND NOT EXISTS (
                SELECT 1 FROM shuttle_allocation a
                JOIN service_job j ON j.id = a.job_id JOIN unit u ON u.id = j.unit_id
                WHERE a.posting_id = t.id AND LOWER(TRIM(u.status)) = 'alor'
              )
              AND NOT EXISTS (
                SELECT 1 FROM hktransactions h
                LEFT JOIN hk_cleanings cleaning ON cleaning.id = h.hk_cleaning_id
                LEFT JOIN service_job job ON job.id = h.service_job_id
                JOIN unit u ON u.id IN (h.unit_id, cleaning.unit_id, job.unit_id)
                WHERE h.owners2_expense_id = t.id AND LOWER(TRIM(u.status)) = 'alor'
              )
            ORDER BY t.`id` ASC
        SQL;
        $transactions = $this->db->fetchAllAssociative($transactionsSql, [
            'yearMonth' => $yearMonth,
        ]);
        $transactions = array_map(function(array $row) {
            $row['direction'] = match (strtolower(trim((string) $row['type']))) {
                'income', 'in', 'ingreso', 'abono' => 'income',
                'expense', 'out', 'gasto', 'egreso' => 'expense',
                default => null,
            };
            $row['id'] = (int)$row['id'];
            $row['category_id'] = isset($row['category_id']) ? (int)$row['category_id'] : null;
            $row['amount'] = isset($row['amount']) ? (float)$row['amount'] : 0.0;
            return $row;
        }, $transactions);

        // EMPLOYEE FINANCIAL LEDGER (salaries + advances for Owners2, overlapping the month)
        $employeeLedgerSql = <<<SQL
            SELECT
                l.`id`,
                l.`employee_id`,
                e.`short_name` AS employee_shortname,
                l.`type`,
                l.`amount`,
                DATE_FORMAT(l.`entry_date`, '%Y-%m-%d')   AS entry_date,
                DATE_FORMAT(l.`period_start`, '%Y-%m-%d') AS period_start,
                DATE_FORMAT(l.`period_end`, '%Y-%m-%d')   AS period_end,
                l.`division`,
                l.`city`,
                l.`cost_centre`
            FROM `employee_financial_ledger` l
            LEFT JOIN `employee` e ON l.`employee_id` = e.`id`
            WHERE l.`division` = 'Owners2'
              AND l.`type` IN ('salary', 'advance')
              AND l.`period_start` <= :end
              AND l.`period_end`   >= :start
            ORDER BY l.`period_start` ASC, l.`id` ASC
        SQL;

        $employeeLedger = $this->db->fetchAllAssociative($employeeLedgerSql, [
            'start' => $start->format('Y-m-d H:i:s'),
            'end'   => $end->format('Y-m-d H:i:s'),
        ]);

        $employeeLedger = array_map(function (array $row) {
            $row['id'] = (int)$row['id'];
            $row['employee_id'] = isset($row['employee_id']) ? (int)$row['employee_id'] : null;
            $row['amount'] = isset($row['amount']) ? (float)$row['amount'] : 0.0;
            $row['division'] = $row['division'] ?? null;
            $row['city'] = $row['city'] ?? null;
            $row['cost_centre'] = $row['cost_centre'] ?? null;
            return $row;
        }, $employeeLedger);

        // Cast numeric strings to floats/ints where applicable
        if ($includeBookings) {
            $bookings = array_map(function(array $row) {
                $row['id'] = (int)$row['id'];
                $row['unit_id'] = isset($row['unit_id']) ? (int)$row['unit_id'] : null;
                $row['guests'] = isset($row['guests']) ? (int)$row['guests'] : null;
                return $row;
            }, $bookings);
        }

        $slices = array_map(function(array $row) {
            $row['id'] = (int)$row['id'];
            $row['booking_id'] = (int)$row['booking_id'];
            $row['unit_id'] = (int)$row['unit_id'];
            $row['room_fee_in_month'] = isset($row['room_fee_in_month']) ? (float)$row['room_fee_in_month'] : 0.0;
            $row['o2_commission_in_month'] = isset($row['o2_commission_in_month']) ? (float)$row['o2_commission_in_month'] : 0.0;
            $row['net_payout_in_month'] = isset($row['net_payout_in_month']) ? (float)$row['net_payout_in_month'] : 0.0;
            $row['owner_payout_in_month'] = isset($row['owner_payout_in_month']) ? (float)$row['owner_payout_in_month'] : 0.0;
            return $row;
        }, $slices);

        return [
            '_meta' => [
                'includeBookings' => $includeBookings,
            ],
            'year' => $year,
            'month' => $month,
            'yearMonth' => $yearMonth,
            'window' => [
                'start' => $start->format('Y-m-d'),
                'end' => $end->format('Y-m-d'),
            ],
            'bookings' => $bookings,
            'cancelledBookingsWithAmounts' => $this->getCancelledBookingsWithAmounts($year, $month),
            'slices' => $slices,
            'commissionByUnit' => $commissionByUnit,
            'commissionByCity' => $commissionByCity,
            'commissionBySource' => $commissionBySource,
            'commissionBySourceCity' => $commissionBySourceCity,
            'commissionByCityUnits' => $commissionByCityUnits,
            'financialTotals' => self::financialTotals($commissionTotals['overall'], $transactions, $employeeLedger),
            'commissionTotals' => $commissionTotals,
            'payoutByCity' => $payoutByCity,
            'payoutTotals' => $payoutTotals,
            'transactions' => $transactions,
            'employeeLedger' => $employeeLedger,
            'count' => [
                'bookings' => count($bookings),
                'slices' => count($slices),
            ],
        ];
    }
    public static function financialTotals(float $commission, array $transactions, array $payroll): array
    {
        $income = $commission;
        $expenses = 0.0;
        foreach ($transactions as $row) {
            if ($row['direction'] === 'income') $income += $row['amount'];
            if ($row['direction'] === 'expense') $expenses += $row['amount'];
        }
        foreach ($payroll as $row) {
            if (in_array($row['type'], ['salary', 'advance'], true)) $expenses += (float) $row['amount'];
        }
        return ['income' => round($income, 2), 'expenses' => round($expenses, 2)];
    }
}

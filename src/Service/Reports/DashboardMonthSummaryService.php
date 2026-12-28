<?php

namespace App\Service\Reports;

use App\Service\PropertyPhotos\LayoutProjection;
use DateInterval;
use DateTimeImmutable;
use Doctrine\DBAL\Connection;
use App\Service\Reports\BookingMonthSliceMetricsService;

/**
 * Aggregates "Month Summary" metrics in ONE pass for the dashboard cards.
 *
 * Data sources (table/columns expected):
 * - unit(id, status, city, client_id)
 * - client(id)
 * - booking_month_slice(yearmonth, o2_commission_in_month, city, booking_id)
 * - all_bookings(id, city, check_in, check_out, guests)
 * - review_action(id, reservation_id, status)  -- where status='made' means posted
 *
 * All queries use DBAL for speed and to avoid entity overhead.
 */
class DashboardMonthSummaryService
{
    public function __construct(
        private Connection $db,
        private BookingMonthSliceMetricsService $bmsMetrics,
        private readonly ?LayoutProjection $layouts = null,
    ) {}

    /**
     * @return array<string, array<int, int>> Month => stars => count
     */
    private function ratingsByMonth(string $start, string $end, bool $byCheckout = false): array
    {
        $column = $byCheckout ? 'COALESCE(check_out, `date`)' : '`date`';
        $rows = $this->db->fetchAllAssociative(<<<SQL
            SELECT SUBSTR({$column}, 1, 7) AS ym, rating, COUNT(*) AS total
            FROM reviews_airbnb_rating
            WHERE {$column} >= :start AND {$column} < :end AND rating BETWEEN 1 AND 5
            GROUP BY SUBSTR({$column}, 1, 7), rating
            SQL, ['start' => $start, 'end' => $end]);

        $counts = [];
        foreach ($rows as $row) {
            $counts[$row['ym']][(int) $row['rating']] = (int) $row['total'];
        }
        return $counts;
    }

    private static function ratingSummary(array $counts): array
    {
        $byStar = array_replace(array_fill(1, 5, 0), $counts);
        $count = array_sum($byStar);
        $sum = 0;
        foreach ($byStar as $stars => $quantity) {
            $sum += $stars * $quantity;
        }
        return [
            'average' => $count ? round($sum / $count, 2) : null,
            'count' => $count,
            'byStar' => $byStar,
        ];
    }

    /**
     * Build a compact payload for the dashboard:
     *  - For year 2025: September, October, November, December
     *  - For years &gt; 2025: January through December
     *  - YTD (from Jan 1 to end of $yearMonth)
     *
     * @param string $yearMonth YYYY-MM
     */
    public function getDashboardMonthSummary(string $yearMonth): array
    {
        if (!preg_match('/^\d{4}-\d{2}$/', $yearMonth)) {
            throw new \InvalidArgumentException('yearMonth must be in YYYY-MM format');
        }

        [$y, $m] = array_map('intval', explode('-', $yearMonth));
        $base = new DateTimeImmutable(sprintf('%04d-%02d-01', $y, $m));

        // For 2025 we only care about the "high season" window (Sep–Dec).
        // For later years we show the full year (Jan–Dec).
        $startMonth = ($y === 2025) ? 9 : 1;

        $counts = $this->ratingsByMonth($y . '-01-01', ($y + 1) . '-01-01');
        $periods = [];
        for ($monthNum = $startMonth; $monthNum <= 12; $monthNum++) {
            $monthDate = new DateTimeImmutable(sprintf('%04d-%02d-01', $y, $monthNum));
            // Use short month name as key (jan, feb, mar, ...) to keep keys stable but
            // consumers typically just care about the ordered values.
            $key = strtolower($monthDate->format('M'));
            $periods[$key] = $this->buildMonth($monthDate);
            $periods[$key]['airbnbRatings'] = self::ratingSummary($counts[$monthDate->format('Y-m')] ?? []);
        }

        // Always append a YTD aggregate up to the requested base month.
        $periods['ytd'] = $this->buildYtd($base);

        return [
            'ok'        => true,
            'year'      => (int)$y,
            'baseMonth' => $base->format('Y-m'),
            'periods'   => $periods,
        ];
    }

    /**
     * Return total O2 commissions per month starting from a given YYYY-MM.
     *
     * @param string $startYearMonth YYYY-MM (inclusive)
     * @return array<int, array{year_month: string, commissions: float}>
     */
    public function getMonthlyCommissionsFrom(string $startYearMonth): array
    {
        if (!preg_match('/^\d{4}-\d{2}$/', $startYearMonth)) {
            throw new \InvalidArgumentException('startYearMonth must be in YYYY-MM format');
        }

        $sql = <<<SQL
            SELECT
                year_month,
                COALESCE(SUM(o2_commission_in_month), 0) AS commissions
            FROM booking_month_slice
            WHERE year_month >= :startYm
            GROUP BY year_month
            ORDER BY year_month ASC
        SQL;

        $rows = $this->db->fetchAllAssociative($sql, ['startYm' => $startYearMonth]);

        return array_map(static function (array $row): array {
            return [
                'year_month'  => (string) $row['year_month'],
                'commissions' => (float) $row['commissions'],
            ];
        }, $rows);
    }


    // A confirmed hold is a private reservation even if its historical hold markers remain.
    private const HOLD = "(LOWER(TRIM(COALESCE(b.guest_type,''))) = 'hold' OR LOWER(TRIM(COALESCE(b.source,''))) = 'hold')";
    private const RESERVATION = "LOWER(TRIM(b.status)) NOT IN ('cancelled','canceled','expired')
        AND LOWER(TRIM(COALESCE(b.guest_type,''))) <> 'block'
        AND LOWER(TRIM(COALESCE(b.source,''))) <> 'block'
        AND (NOT " . self::HOLD . " OR b.confirmed_at IS NOT NULL)";

    private function arrivals(string $from, string $to, bool $financialResults = false): array
    {
        $unitFilter = $financialResults ? 'AND ' . FinancialResultsUnitScope::UNIT : '';
        return $this->db->fetchAssociative(
            "SELECT COUNT(*) AS reservations, COALESCE(SUM(b.guests),0) AS guests,
                    COALESCE(SUM(CASE WHEN " . BookingMonthSliceMetricsService::COMMERCIAL_CHANNEL . " = 'Airbnb' THEN b.guests END),0) AS guestsAirbnb,
                    COALESCE(SUM(CASE WHEN " . BookingMonthSliceMetricsService::COMMERCIAL_CHANNEL . " = 'Private' THEN b.guests END),0) AS guestsHausin,
                    COUNT(CASE WHEN u.city = 'Playa del Carmen' THEN 1 END) AS reservationsPlaya,
                    COUNT(CASE WHEN u.city = 'Tulum' THEN 1 END) AS reservationsTulum,
                    COALESCE(SUM(CASE WHEN u.city = 'Playa del Carmen' THEN b.guests END),0) AS guestsPlaya,
                    COALESCE(SUM(CASE WHEN u.city = 'Tulum' THEN b.guests END),0) AS guestsTulum,
                    COUNT(CASE WHEN LOWER(TRIM(COALESCE(b.guest_type,''))) = 'owner' THEN 1 END) AS owners,
                    COUNT(CASE WHEN " . BookingMonthSliceMetricsService::COMMERCIAL_CHANNEL . " = 'Airbnb' THEN 1 END) AS commercial_airbnb,
                    COUNT(CASE WHEN " . BookingMonthSliceMetricsService::COMMERCIAL_CHANNEL . " = 'Private' THEN 1 END) AS commercial_private,
                    COUNT(CASE WHEN LOWER(TRIM(b.source)) = 'airbnb' AND NOT " . self::HOLD . " THEN 1 END) AS airbnb,
                    COUNT(CASE WHEN LOWER(TRIM(b.source)) = 'private' OR " . self::HOLD . " THEN 1 END) AS private_count
             FROM all_bookings b LEFT JOIN unit u ON u.id = b.unit_id
             WHERE b.check_in >= :from AND b.check_in < :to $unitFilter
               AND LOWER(TRIM(COALESCE(b.guest_type,''))) <> 'client'
               AND " . self::RESERVATION,
            ['from' => substr($from, 0, 10), 'to' => substr($to, 0, 10)]
        );
    }

    private function grossEarnings(string $ym, bool $financialResults = false): array
    {
        $sliceFilter = $financialResults ? 'AND ' . FinancialResultsUnitScope::SLICE : '';
        return $this->db->fetchAssociative(
            "SELECT COALESCE(SUM(bms.payout_in_month),0) AS total,
                    COALESCE(SUM(CASE WHEN u.city = 'Playa del Carmen' THEN bms.payout_in_month END),0) AS playa,
                    COALESCE(SUM(CASE WHEN u.city = 'Tulum' THEN bms.payout_in_month END),0) AS tulum
             FROM `booking_month_slice` bms
               INNER JOIN `unit` u ON u.`id` = bms.`unit_id`
             WHERE bms.`year_month` = :ym $sliceFilter
               AND u.`payment_type` = 'Owners2'",
            ['ym' => $ym]
        );
    }

    private function calendarOccupancy(string $ym, string $from, string $to, int $days, bool $financialResults = false): array
    {
        $unitFilter = $financialResults ? 'AND ' . FinancialResultsUnitScope::UNIT : '';
        $sliceFilter = $financialResults ? 'AND ' . FinancialResultsUnitScope::SLICE : '';
        $occRows = $this->db->fetchAllAssociative(
            "SELECT
                 u.id   AS unit_id,
                 u.city AS city,
                 COALESCE(SUM(CASE WHEN b.id IS NOT NULL THEN bms.nights_in_month ELSE 0 END), 0) AS nights_in_month
             FROM `unit` u
             LEFT JOIN `booking_month_slice` bms
               ON bms.`unit_id` = u.`id`
              AND bms.`year_month` = :ym $sliceFilter
             LEFT JOIN all_bookings b ON b.id = bms.booking_id AND " . self::RESERVATION . "
             WHERE (u.`date_ended` IS NULL OR u.`date_ended` >= :from)
               AND (u.`date_started` IS NULL OR u.`date_started` < :to)
               AND LOWER(COALESCE(u.`status`,'')) NOT IN ('inactive','onboarding','alor','internal') $unitFilter
             GROUP BY u.id, u.city",
            ['ym' => $ym, 'from' => $from, 'to' => $to]
        );

        $nights = $capacity = ['overall' => 0, 'playa' => 0, 'tulum' => 0];
        foreach ($occRows as $row) {
            $city = ['Playa del Carmen' => 'playa', 'Tulum' => 'tulum'][$row['city']] ?? null;
            foreach (array_filter(['overall', $city]) as $key) {
                $nights[$key] += (float) $row['nights_in_month'];
                $capacity[$key] += $days;
            }
        }
        $result = [];
        foreach ($capacity as $key => $available) {
            $result[$key] = $available ? $nights[$key] / $available : null;
        }
        return $result;
    }

    public function commercialOverview(string $ym): array
    {
        $timezone = new \DateTimeZone('America/Cancun');
        $start = new DateTimeImmutable($ym . '-01', $timezone);
        $today = new DateTimeImmutable('today', $timezone);
        $end = $start->modify('+1 month');
        $arrivals = $this->arrivals($start->format('Y-m-d'), $end->format('Y-m-d'), financialResults: true);
        $eligible = FinancialResultsUnitScope::UNIT;
        $active = null;
        if ($ym === $today->format('Y-m')) {
            $active = $this->db->fetchAllKeyValue(
                "SELECT COALESCE(city, 'Unknown'), COUNT(*) FROM unit u
                 WHERE LOWER(TRIM(status)) = 'active' GROUP BY COALESCE(city, 'Unknown')"
            );
        } elseif ($end <= $today) {
            $active = $this->db->fetchAllKeyValue(
                "SELECT COALESCE(city, 'Unknown'), COUNT(*) FROM unit u
                 WHERE $eligible AND date_started < :nextMonth AND (date_ended IS NULL OR date_ended >= :nextMonth)
                 GROUP BY COALESCE(city, 'Unknown')",
                ['nextMonth' => $end->format('Y-m-d')]
            );
        }
        return [
            'airbnbRatings' => self::ratingSummary($this->ratingsByMonth(
                $start->format('Y-m-d'), $end->format('Y-m-d'), byCheckout: true
            )[$ym] ?? []),
            'arrivals' => array_map('intval', $arrivals),
            'gross' => array_map('floatval', $this->grossEarnings($ym, financialResults: true)),
            'active' => $active,
            'channelAmounts' => $this->bmsMetrics->channelAmounts($ym),
            'occupancy' => $this->calendarOccupancy($ym, $start->format('Y-m-d H:i:s'), $end->format('Y-m-d H:i:s'), (int) $start->format('t'), financialResults: true),
            'recordedChanges' => $this->db->fetchAllAssociative(
                "SELECT unit_name, city,
                        CASE WHEN date_started >= :start AND date_started < :end THEN date_started END AS date_started,
                        CASE WHEN date_ended >= :start AND date_ended < :end THEN date_ended END AS date_ended
                 FROM unit u
                 WHERE $eligible AND ((date_started >= :start AND date_started < :end)
                    OR (date_ended >= :start AND date_ended < :end))
                 ORDER BY city, unit_name",
                ['start' => $start->format('Y-m-d'), 'end' => min($end, $today->modify('+1 day'))->format('Y-m-d')]
            ),
            'unitTypes' => $this->unitTypes($eligible),
        ];
    }

    private function unitTypes(string $eligible): array
    {
        if (!$this->layouts) {
            return $this->db->fetchFirstColumn("SELECT DISTINCT type FROM unit u WHERE $eligible AND TRIM(type) <> '' ORDER BY type");
        }
        $rows = $this->layouts->projectTypes($this->db->fetchAllAssociative("SELECT id,type FROM unit u WHERE $eligible"));
        $types = array_unique(array_filter(array_column($rows, 'type'), static fn ($type) => trim((string)$type) !== ''));
        sort($types);
        return $types;
    }

    private function meanOccupancy(array $values): ?float
    {
        return $values ? array_sum($values) / count($values) : null;
    }

    private function buildMonth(DateTimeImmutable $month): array
    {
        $ym   = $month->format('Y-m');
        $from = $month->format('Y-m-01 00:00:00');
        $to   = $month->add(new DateInterval('P1M'))->format('Y-m-01 00:00:00');

        // Units & clients active during this month window
        // Active-in-window means:
        //  - (date_ended IS NULL OR date_ended >= :from)
        //  - AND (date_started IS NULL OR date_started < :to)
        //  - AND status NOT IN ('Inactive','Onboarding','Alor','Internal') (case-insensitive)
        $units = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM unit
             WHERE (date_ended IS NULL OR date_ended >= :from)
               AND (date_started IS NULL OR date_started < :to)
               AND LOWER(COALESCE(status,'')) NOT IN ('inactive','onboarding','alor','internal')",
            ['from' => $from, 'to' => $to]
        );

        $unitsPlaya = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM unit
             WHERE (date_ended IS NULL OR date_ended >= :from)
               AND (date_started IS NULL OR date_started < :to)
               AND LOWER(COALESCE(status,'')) NOT IN ('inactive','onboarding','alor','internal')
               AND city = 'Playa del Carmen'",
            ['from' => $from, 'to' => $to]
        );

        $unitsTulum = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM unit
             WHERE (date_ended IS NULL OR date_ended >= :from)
               AND (date_started IS NULL OR date_started < :to)
               AND LOWER(COALESCE(status,'')) NOT IN ('inactive','onboarding','alor','internal')
               AND city = 'Tulum'",
            ['from' => $from, 'to' => $to]
        );

        $clients = (int)$this->db->fetchOne(
            "SELECT COUNT(DISTINCT client_id) FROM unit
             WHERE client_id IS NOT NULL
               AND (date_ended IS NULL OR date_ended >= :from)
               AND (date_started IS NULL OR date_started < :to)
               AND LOWER(COALESCE(status,'')) NOT IN ('inactive','onboarding','alor','internal')",
            ['from' => $from, 'to' => $to]
        );

        // Commissions (delegate booking_month_slice aggregation to the shared metrics service)
        $sliceMetrics = $this->bmsMetrics->getMetrics($ym);

        $commissions = 0.0;
        $commissionsPlaya = 0.0;
        $commissionsTulum = 0.0;

        $commissionByCity = $sliceMetrics['commissionByCity'] ?? [];
        if (is_array($commissionByCity)) {
            foreach ($commissionByCity as $row) {
                $city = (string)($row['city'] ?? '');
                $val  = (float)($row['o2_commission'] ?? 0);
                $commissions += $val;

                if ($city === 'Playa del Carmen') {
                    $commissionsPlaya = $val;
                } elseif ($city === 'Tulum') {
                    $commissionsTulum = $val;
                }
            }
        }

        // Gross earnings for Owners2-managed units (sum of payout_in_month)
        $gross = $this->grossEarnings($ym);

        // O2Transactions net (Ingresos - Gastos) for this month
        $o2Net = (float)$this->db->fetchOne(
            "SELECT COALESCE(SUM(
                 CASE
                   WHEN type = 'Ingreso' THEN amount
                   WHEN type = 'Gasto'   THEN -amount
                   ELSE 0
                 END
             ), 0)
             FROM `o2transactions`
             WHERE `date` >= :from AND `date` < :to",
            ['from' => $from, 'to' => $to]
        );

        // Employee financial ledger (Owners2 division, salary entries) – positive amount but represents expense
        // We consider salary rows whose period range overlaps the month window.
        $employeeNet = (float)$this->db->fetchOne(
            "SELECT COALESCE(SUM(amount),0)
             FROM `employee_financial_ledger`
             WHERE `type` = 'salary'
               AND `division` = 'Owners2'
               AND `period_start` < :to
               AND `period_end` >= :from",
            ['from' => $from, 'to' => $to]
        );

        // Net result = commissions + o2 net + employee net (employeeNet is an expense, so we subtract it)
        $netResult = $commissions + $o2Net - $employeeNet;

        // Reservations & Guests (check_in month = column month)
        $arrivals = $this->arrivals($from, $to);

        // Reviews (eligible = check_out in month; made = review_action.status='made')
        $reviewsTotal = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM `all_bookings`
             WHERE `check_out` >= :from AND `check_out` < :to
               AND `source` = 'Airbnb'
               AND `status` = 'Past'",
            ['from' => $from, 'to' => $to]
        );

        $reviewsMade = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM `review_action` ra
               INNER JOIN `all_bookings` b ON b.`id` = ra.`reservation_id`
             WHERE ra.`status` = 'made'
               AND b.`check_out` >= :from AND b.`check_out` < :to
               AND b.`source` = 'Airbnb'
               AND b.`status` = 'Past'",
            ['from' => $from, 'to' => $to]
        );

        $reviewsSkipped = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM `review_action` ra
               INNER JOIN `all_bookings` b ON b.`id` = ra.`reservation_id`
             WHERE ra.`status` = 'skipped'
               AND b.`check_out` >= :from AND b.`check_out` < :to
               AND b.`source` = 'Airbnb'
               AND b.`status` = 'Past'",
            ['from' => $from, 'to' => $to]
        );

        $reviewsTimeout = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM `review_action` ra
               INNER JOIN `all_bookings` b ON b.`id` = ra.`reservation_id`
             WHERE ra.`status` = 'timeout'
               AND b.`check_out` >= :from AND b.`check_out` < :to
               AND b.`source` = 'Airbnb'
               AND b.`status` = 'Past'",
            ['from' => $from, 'to' => $to]
        );

        // Booking status counts (by check-in month)
        $statusRows = $this->db->fetchAllAssociative(
            "SELECT `status`, COUNT(*) AS cnt
             FROM `all_bookings`
             WHERE `check_in` >= :from AND `check_in` < :to
             GROUP BY `status`",
            ['from' => $from, 'to' => $to]
        );
        $statusCounts = [];
        foreach ($statusRows as $row) {
            $k = strtolower((string)($row['status'] ?? ''));
            $statusCounts[$k !== '' ? $k : 'unknown'] = (int)$row['cnt'];
        }

        // Occupancy per unit (using booking_month_slice nights_in_month)
        $occupancy = $this->calendarOccupancy($ym, $from, $to, (int) $month->format('t'));
        return [
            'label'        => $ym,
            'units'        => $units,
            'clients'      => $clients,
            'unitsPlaya'   => $unitsPlaya,
            'unitsTulum'   => $unitsTulum,
            'commissions'  => round($commissions, 2),
            'commissionsPlaya'  => round($commissionsPlaya, 2),
            'commissionsTulum'  => round($commissionsTulum, 2),
            'grossEarnings' => round((float)$gross['total'], 2),
            'grossEarningsPlaya' => round((float)$gross['playa'], 2),
            'grossEarningsTulum' => round((float)$gross['tulum'], 2),
            'reservationsPlaya' => (int)$arrivals['reservationsPlaya'],
            'reservationsTulum' => (int)$arrivals['reservationsTulum'],
            'guestsPlaya' => (int)$arrivals['guestsPlaya'],
            'guestsTulum' => (int)$arrivals['guestsTulum'],
            'netResult'    => round($netResult, 2),
            'reservations' => (int)$arrivals['reservations'],
            'reservationsAirbnb'  => (int)$arrivals['airbnb'],
            'reservationsPrivate' => (int)$arrivals['private_count'],
            'guests'       => (int)$arrivals['guests'],
            'reviews'      => [
                'total'   => $reviewsTotal,
                'made'    => $reviewsMade,
                'skipped' => $reviewsSkipped,
                'timeout' => $reviewsTimeout,
            ],
            'status'      => $statusCounts,
            'occupancy'   => [
                'overall' => $occupancy['overall'],
                'playa'   => $occupancy['playa'],
                'tulum'   => $occupancy['tulum'],
            ],
        ];
    }

    private function buildYtd(DateTimeImmutable $untilMonthInclusive): array
    {
        $year = (int)$untilMonthInclusive->format('Y');

        // For 2025 we only want YTD to cover Sep–Dec.
        // For other years, YTD covers Jan–Dec as usual.
        if ($year === 2025) {
            $fromDate = new DateTimeImmutable(sprintf('%04d-09-01 00:00:00', $year));
            $startYm  = sprintf('%04d-09', $year);
        } else {
            $fromDate = new DateTimeImmutable(sprintf('%04d-01-01 00:00:00', $year));
            $startYm  = sprintf('%04d-01', $year);
        }

        $from = $fromDate->format('Y-m-d H:i:s');
        $to   = $untilMonthInclusive->add(new DateInterval('P1M'))->format('Y-m-01 00:00:00');

        // Units & clients active as of the end of the YTD window
        $units = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM unit
             WHERE status = 'Active'
               AND (date_started IS NULL OR date_started < :to)",
            ['to' => $to]
        );

        $unitsPlaya = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM unit
             WHERE status = 'Active'
               AND (date_started IS NULL OR date_started < :to)
               AND city = 'Playa del Carmen'",
            ['to' => $to]
        );

        $unitsTulum = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM unit
             WHERE status = 'Active'
               AND (date_started IS NULL OR date_started < :to)
               AND city = 'Tulum'",
            ['to' => $to]
        );

        $clients = (int)$this->db->fetchOne(
            "SELECT COUNT(DISTINCT client_id) FROM unit
             WHERE status = 'Active'
               AND client_id IS NOT NULL
               AND (date_started IS NULL OR date_started < :to)",
            ['to' => $to]
        );

        $ymEnd = $untilMonthInclusive->format('Y-m');

        // YTD commissions (range sum) with city breakdown
        $ytdCommissionRows = $this->db->fetchAllAssociative(
            "SELECT city, COALESCE(SUM(o2_commission_in_month),0) AS o2_commission
             FROM `booking_month_slice`
             WHERE `year_month` >= :startYm AND `year_month` <= :endYm
             GROUP BY city",
            ['startYm' => $startYm, 'endYm' => $ymEnd]
        );

        $commissions = 0.0;
        $commissionsPlaya = 0.0;
        $commissionsTulum = 0.0;

        foreach ($ytdCommissionRows as $row) {
            $city = (string)($row['city'] ?? '');
            $val  = (float)($row['o2_commission'] ?? 0);
            $commissions += $val;

            if ($city === 'Playa del Carmen') {
                $commissionsPlaya = $val;
            } elseif ($city === 'Tulum') {
                $commissionsTulum = $val;
            }
        }

        $grossEarnings = (float)$this->db->fetchOne(
            "SELECT COALESCE(SUM(b.payout_in_month),0)
             FROM `booking_month_slice` b
               INNER JOIN `unit` u ON u.`id` = b.`unit_id`
             WHERE b.`year_month` >= :startYm AND b.`year_month` <= :endYm
               AND u.`payment_type` = 'Owners2'",
            ['startYm' => $startYm, 'endYm' => $ymEnd]
        );

        // O2Transactions net (Ingresos - Gastos) over the YTD window
        $o2Net = (float)$this->db->fetchOne(
            "SELECT COALESCE(SUM(
                 CASE
                   WHEN type = 'Ingreso' THEN amount
                   WHEN type = 'Gasto'   THEN -amount
                   ELSE 0
                 END
             ), 0)
             FROM `o2transactions`
             WHERE `date` >= :from AND `date` < :to",
            ['from' => $from, 'to' => $to]
        );

        // Employee financial ledger (Owners2 division, salary entries) – positive amount but expense
        // Consider rows whose salary period overlaps the YTD window.
        $employeeNet = (float)$this->db->fetchOne(
            "SELECT COALESCE(SUM(amount),0)
             FROM `employee_financial_ledger`
             WHERE `type` = 'salary'
               AND `division` = 'Owners2'
               AND `period_start` < :to
               AND `period_end` >= :from",
            ['from' => $from, 'to' => $to]
        );

        $netResult = $commissions + $o2Net - $employeeNet;

        $arrivals = $this->arrivals($from, $to);

        $reviewsTotal = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM `all_bookings`
             WHERE `check_out` >= :from AND `check_out` < :to
               AND `source` = 'Airbnb'
               AND `status` = 'Past'",
            ['from' => $from, 'to' => $to]
        );

        $reviewsMade = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM `review_action` ra
               INNER JOIN `all_bookings` b ON b.`id` = ra.`reservation_id`
             WHERE ra.`status` = 'made'
               AND b.`check_out` >= :from AND b.`check_out` < :to
               AND b.`source` = 'Airbnb'
               AND b.`status` = 'Past'",
            ['from' => $from, 'to' => $to]
        );

        $reviewsSkipped = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM `review_action` ra
               INNER JOIN `all_bookings` b ON b.`id` = ra.`reservation_id`
             WHERE ra.`status` = 'skipped'
               AND b.`check_out` >= :from AND b.`check_out` < :to
               AND b.`source` = 'Airbnb'
               AND b.`status` = 'Past'",
            ['from' => $from, 'to' => $to]
        );

        $reviewsTimeout = (int)$this->db->fetchOne(
            "SELECT COUNT(*) FROM `review_action` ra
               INNER JOIN `all_bookings` b ON b.`id` = ra.`reservation_id`
             WHERE ra.`status` = 'timeout'
               AND b.`check_out` >= :from AND b.`check_out` < :to
               AND b.`source` = 'Airbnb'
               AND b.`status` = 'Past'",
            ['from' => $from, 'to' => $to]
        );

        // YTD occupancy per unit using booking_month_slice (sum nights_in_month over YTD window)
        $interval = $fromDate->diff($untilMonthInclusive->add(new DateInterval('P1M')));
        $daysInWindow = (int) $interval->days;

        $occYtdRows = $this->db->fetchAllAssociative(
            "SELECT
                 u.id   AS unit_id,
                 u.city AS city,
                 COALESCE(SUM(CASE WHEN b.id IS NOT NULL THEN bms.nights_in_month ELSE 0 END), 0) AS nights_in_window
             FROM `unit` u
             LEFT JOIN `booking_month_slice` bms
               ON bms.`unit_id` = u.`id`
              AND bms.`year_month` >= :startYm
              AND bms.`year_month` <= :endYm
             LEFT JOIN all_bookings b ON b.id = bms.booking_id AND " . self::RESERVATION . "
             WHERE (u.`date_ended` IS NULL OR u.`date_ended` >= :from)
               AND (u.`date_started` IS NULL OR u.`date_started` < :to)
               AND LOWER(COALESCE(u.`status`,'')) NOT IN ('inactive','onboarding','alor','internal')
             GROUP BY u.id, u.city",
            ['startYm' => $startYm, 'endYm' => $ymEnd, 'from' => $from, 'to' => $to]
        );

        $occYtdOverall = [];
        $occYtdPlaya   = [];
        $occYtdTulum   = [];

        if ($daysInWindow > 0) {
            foreach ($occYtdRows as $row) {
                $nights = (float) ($row['nights_in_window'] ?? 0);
                $occ    = $nights / $daysInWindow; // 0–1 scale over the YTD window

                $occYtdOverall[] = $occ;

                $city = (string) ($row['city'] ?? '');
                if ($city === 'Playa del Carmen') {
                    $occYtdPlaya[] = $occ;
                } elseif ($city === 'Tulum') {
                    $occYtdTulum[] = $occ;
                }
            }
        }

        $occupancyYtdOverall = $this->meanOccupancy($occYtdOverall);
        $occupancyYtdPlaya   = $this->meanOccupancy($occYtdPlaya);
        $occupancyYtdTulum   = $this->meanOccupancy($occYtdTulum);

        return [
            'label'        => sprintf('%04d-YTD', $year),
            'units'        => $units,
            'clients'      => $clients,
            'unitsPlaya'   => $unitsPlaya,
            'unitsTulum'   => $unitsTulum,
            'commissions'  => round($commissions, 2),
            'grossEarnings' => round($grossEarnings, 2),
            'netResult'    => round($netResult, 2),
            'commissionsPlaya'  => round($commissionsPlaya, 2),
            'commissionsTulum'  => round($commissionsTulum, 2),
            'reservations' => (int)$arrivals['reservations'],
            'reservationsAirbnb'  => (int)$arrivals['airbnb'],
            'reservationsPrivate' => (int)$arrivals['private_count'],
            'guests'       => (int)$arrivals['guests'],
            'reviews'      => [
                'total'   => $reviewsTotal,
                'made'    => $reviewsMade,
                'skipped' => $reviewsSkipped,
                'timeout' => $reviewsTimeout,
            ],
            'occupancy'    => [
                'overall' => $occupancyYtdOverall,
                'playa'   => $occupancyYtdPlaya,
                'tulum'   => $occupancyYtdTulum,
            ],
        ];
    }


}
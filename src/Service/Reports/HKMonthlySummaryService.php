<?php

namespace App\Service\Reports;

use Doctrine\DBAL\Connection;
use DateTimeImmutable;
use DateTimeZone;

/**
 * HKMonthlySummaryService (reset)
 *
 * For now we only expose hktransactions rows in a simple, report-friendly shape.
 */
class HKMonthlySummaryService
{
    public function __construct(private readonly Connection $db)
    {
    }

    public function getFinancialJobWarnings(string $period, string $company, ?DateTimeImmutable $today = null): array
    {
        $start = new DateTimeImmutable($period.'-01');
        $today ??= new DateTimeImmutable('today', new DateTimeZone('America/Cancun'));
        $destination = $company === 'hausin' ? '=' : '<>';
        return $this->db->fetchAllAssociative(<<<SQL
            SELECT job.id, job.description, job.scheduled_date AS date, job.status, u.city,
                   u.unit_name, provider.name AS assignee,
                   (EXISTS (SELECT 1 FROM hktransactions hk WHERE hk.service_job_id = job.id AND hk.unit_id = job.unit_id)
                     OR EXISTS (SELECT 1 FROM shuttle_allocation sh WHERE sh.job_id = job.id)) AS allocated
            FROM service_job job
            LEFT JOIN unit u ON u.id = job.unit_id
            LEFT JOIN service_providers provider ON provider.id = job.provider_id
            WHERE job.scheduled_date >= :start AND job.scheduled_date < :end
              AND LOWER(TRIM(COALESCE(u.status, ''))) <> 'alor'
              AND job.category_id {$destination} :shuttle
              AND ((job.status = 'pending' AND job.scheduled_date <= :today)
                OR (job.status = 'done' AND NOT EXISTS (
                    SELECT 1 FROM hktransactions hk WHERE hk.service_job_id = job.id AND hk.unit_id = job.unit_id
                ) AND NOT EXISTS (SELECT 1 FROM shuttle_allocation sh WHERE sh.job_id = job.id)))
            ORDER BY job.scheduled_date, job.id
        SQL, ['start'=>$start->format('Y-m-d'), 'end'=>$start->modify('+1 month')->format('Y-m-d'),
            'today'=>$today->format('Y-m-d'), 'shuttle'=>\App\Service\ServiceJobBilling::SHUTTLE_CATEGORY_ID]);
    }

    /** Pending work for the cleaning-results card, independent of generated transactions. */
    public function getPendingCleaningWorkByMonth(int $year, int $month, string $city): array
    {
        $start = new DateTimeImmutable(sprintf('%04d-%02d-01', $year, $month));
        $params = ['start' => $start->format('Y-m-d'), 'end' => $start->modify('+1 month')->format('Y-m-d'), 'city' => strtolower(trim($city))];
        $cleaningTypeFilter = $start >= new DateTimeImmutable('2026-12-01')
            ? " AND LOWER(TRIM(COALESCE(hc.cleaning_type, ''))) IN ('checkout', 'owner')" : '';
        $cleanings = $this->db->fetchAllAssociative(<<<'SQL'
            SELECT LOWER(TRIM(hc.status)) AS status, COUNT(*) AS count FROM hk_cleanings hc
            LEFT JOIN unit u ON u.id = hc.unit_id
            WHERE hc.checkout_date >= :start AND hc.checkout_date < :end
              AND LOWER(TRIM(COALESCE(u.city, hc.city, ''))) = :city
              AND LOWER(TRIM(COALESCE(hc.status, ''))) IN ('pending', 'done')
              AND LOWER(TRIM(COALESCE(hc.report_status, ''))) <> 'reported'
        SQL . $cleaningTypeFilter . ' GROUP BY LOWER(TRIM(hc.status))', $params);
        $serviceCounts = $this->getServiceJobReviewCountsByMonth($year, $month, $city);
        $counts = ['pending' => 0, 'jobs_pending' => 0, 'done_unreported' => 0, 'jobs_done_unallocated' => 0];
        foreach ($cleanings as $row) {
            $counts[$row['status'] === 'done' ? 'done_unreported' : 'pending'] = (int) $row['count'];
        }
        $counts = array_replace($counts, $serviceCounts);
        return $counts;
    }

    /** All Service Job categories participate in workflow review, regardless of report cutover. */
    public function getServiceJobReviewCountsByMonth(int $year, int $month, string $city, bool $financialResults = false): array
    {
        $start = new DateTimeImmutable(sprintf('%04d-%02d-01', $year, $month));
        $params = ['start' => $start->format('Y-m-d'), 'end' => $start->modify('+1 month')->format('Y-m-d'), 'city' => strtolower(trim($city))];
        $unitFilter = $financialResults ? "AND LOWER(TRIM(COALESCE(u.status, ''))) <> 'alor'" : '';
        $services = $this->db->fetchAllAssociative(<<<SQL
            SELECT job.status, COUNT(*) AS count FROM service_job job
            INNER JOIN unit u ON u.id = job.unit_id
            WHERE job.scheduled_date >= :start AND job.scheduled_date < :end
              AND LOWER(TRIM(u.city)) = :city
              $unitFilter
              AND (job.status = 'pending' OR (job.status = 'done' AND NOT EXISTS (
                  SELECT 1 FROM hktransactions hk WHERE hk.service_job_id = job.id AND hk.unit_id = job.unit_id
              ) AND NOT EXISTS (SELECT 1 FROM shuttle_allocation shuttle WHERE shuttle.job_id = job.id)))
            GROUP BY job.status
        SQL, $params);
        $counts = ['jobs_pending' => 0, 'jobs_done_unallocated' => 0];
        foreach ($services as $row) {
            $counts[$row['status'] === 'done' ? 'jobs_done_unallocated' : 'jobs_pending'] = (int) $row['count'];
        }
        return $counts;
    }

    /**
     * Return HK transactions rows for a month.
     *
     * Output columns:
     *  - id
     *  - unit_id
     *  - unit_name
     *  - date
     *  - category_id
     *  - category_name
     *  - cost_centre
     *  - description
     *  - paid
     *  - charged
     *  - allocation_target
     *  - city
     *  - report_status
     */
    public function getCleaningsByMonth(int $year, int $month, ?string $city = null, bool $financialResults = false): array
    {
        $start = sprintf('%04d-%02d-01', $year, $month);

        $sql = "
            SELECT
              hk.id AS id,
              job.category_id AS service_job_category_id,
              job.status AS service_job_status,
              job.id AS service_job_id, hk.hk_cleaning_id,
              hc.checkout_date AS cleaning_date, COALESCE(cleaning_unit.city, hc.city) AS cleaning_city,
              hk.unit_id AS unit_id,
              u.unit_name AS unit_name, u.status AS unit_status,
              DATE(hk.`date`) AS `date`,
              hk.category_id AS category_id,
              tc.name AS category_name,
              hk.cost_centre AS cost_centre,
              hk.description AS description,
              CAST(COALESCE(hk.paid, 0) AS DECIMAL(10,2)) AS paid,
              CAST(COALESCE(hk.charged, 0) AS DECIMAL(10,2)) AS charged,
              hk.allocation_target AS allocation_target,
              hk.city AS city,
              hc.report_status AS report_status
            FROM hktransactions hk
            LEFT JOIN service_job job ON job.id = hk.service_job_id
            LEFT JOIN unit u ON u.id = hk.unit_id
            LEFT JOIN transaction_category tc ON tc.id = hk.category_id
            LEFT JOIN hk_cleanings hc ON hc.id = hk.hk_cleaning_id
            LEFT JOIN unit cleaning_unit ON cleaning_unit.id = hc.unit_id
            WHERE DATE(hk.`date`) BETWEEN :start AND LAST_DAY(:start)
              AND LOWER(COALESCE(hc.status, '')) <> 'cancelled'
        ";

        if ($financialResults) {
            // Some historical postings identify the unit only through the cleaning or job.
            $sql .= " AND LOWER(TRIM(COALESCE(u.status, ''))) <> 'alor'
                      AND LOWER(TRIM(COALESCE(cleaning_unit.status, ''))) <> 'alor'
                      AND NOT EXISTS (SELECT 1 FROM unit job_unit WHERE job_unit.id = job.unit_id
                                      AND LOWER(TRIM(job_unit.status)) = 'alor')";
        }
        $params = ['start' => $start];

        if ($city !== null && $city !== '' && strtolower($city) !== 'all') {
            $sql .= " AND LOWER(COALESCE(u.city, hk.city, '')) = LOWER(:city)";
            $params['city'] = $city;
        }

        $sql .= " ORDER BY DATE(hk.`date`) ASC, hk.id ASC";

        return $this->db->fetchAllAssociative($sql, $params);
    }

    /**
     * Sum the amount charged for completed cleanings in a city for a month.
     *
     * Reported cleanings are included because reporting does not replace the
     * underlying Done cleaning status.
     */
    public function getCompletedCleaningChargesByMonth(int $year, int $month, string $city): float
    {
        $start = sprintf('%04d-%02d-01', $year, $month);

        $sql = <<<'SQL'
            SELECT COALESCE(SUM(COALESCE(hc.o2_collected_fee, 0)), 0)
            FROM hk_cleanings hc
            INNER JOIN unit u ON u.id = hc.unit_id
            WHERE DATE(hc.checkout_date) BETWEEN :start AND LAST_DAY(:start)
              AND LOWER(TRIM(COALESCE(u.city, ''))) = LOWER(:city)
              AND LOWER(TRIM(COALESCE(u.status, ''))) <> 'alor'
              AND LOWER(TRIM(COALESCE(hc.status, ''))) = 'done'
              AND UPPER(TRIM(COALESCE(hc.bill_to, ''))) IN ('OWNERS2', 'CLIENT', 'GUEST')
        SQL;

        return (float) $this->db->fetchOne($sql, ['start' => $start, 'city' => $city]);
    }

    /**
     * Return completed cleaning charges and costs for one cleaning type in a month.
     */
    public function getCompletedCleaningTotalsByTypeMonth(int $year, int $month, string $cleaningType): array
    {
        $start = sprintf('%04d-%02d-01', $year, $month);

        $sql = <<<'SQL'
            SELECT
              COALESCE(SUM(COALESCE(hc.o2_collected_fee, 0)), 0) AS charged,
              COALESCE(SUM(COALESCE(hc.cleaning_cost, 0) + COALESCE(hc.laundry_cost, 0)), 0) AS paid
            FROM hk_cleanings hc
            WHERE DATE(hc.checkout_date) BETWEEN :start AND LAST_DAY(:start)
              AND LOWER(TRIM(COALESCE(hc.status, ''))) = 'done'
              AND LOWER(TRIM(COALESCE(hc.cleaning_type, ''))) = LOWER(:cleaning_type)
        SQL;

        $row = $this->db->fetchAssociative($sql, [
            'start' => $start,
            'cleaning_type' => $cleaningType,
        ]);

        return [
            'charged' => (float) ($row['charged'] ?? 0),
            'paid' => (float) ($row['paid'] ?? 0),
        ];
    }


    /**
     * Return HR ledger rows (salary + advance, optionally deduction) for HK cost centres for a month.
     *
     * Output columns:
     *  - id
     *  - employee_id
     *  - employee_shortname
     *  - type (salary|advance|deduction)
     *  - amount
     *  - period_start
     *  - period_end
     *  - cost_centre (HK_General|HK_Playa|HK_Tulum)
     *  - area
     *  - city
     */
    public function getHrByMonth(int $year, int $month, bool $includeDeductions = false): array
    {
        if ($month < 1 || $month > 12) {
            throw new \InvalidArgumentException('Month must be 1..12');
        }

        $tz = new DateTimeZone('UTC');
        $start = new DateTimeImmutable(sprintf('%04d-%02d-01 00:00:00', $year, $month), $tz);
        $end = $start->modify('last day of this month')->setTime(23, 59, 59);

        $types = $includeDeductions
            ? "'salary','advance','deduction'"
            : "'salary','advance'";

        $sql = <<<SQL
            SELECT
              l.`id` AS id,
              l.`employee_id` AS employee_id,
              e.`short_name` AS employee_shortname,
              l.`type` AS type,
              CAST(COALESCE(l.`amount`, 0) AS DECIMAL(10,2)) AS amount,
              DATE_FORMAT(l.`period_start`, '%Y-%m-%d') AS period_start,
              DATE_FORMAT(l.`period_end`, '%Y-%m-%d') AS period_end,
              l.`cost_centre` AS cost_centre,
              l.`area` AS area,
              l.`city` AS city
            FROM `employee_financial_ledger` l
            LEFT JOIN `employee` e ON e.`id` = l.`employee_id`
            WHERE l.`type` IN ($types)
              AND l.`cost_centre` IN ('HK_General', 'HK_Playa', 'HK_Tulum')
              AND l.`period_start` <= :end
              AND l.`period_end` >= :start
            ORDER BY l.`period_start` ASC, l.`id` ASC
        SQL;

        return $this->db->fetchAllAssociative($sql, [
            'start' => $start->format('Y-m-d H:i:s'),
            'end' => $end->format('Y-m-d H:i:s'),
        ]);
    }
}
<?php
namespace App\Tests\Service\Reports;

use App\Service\Reports\HKMonthlySummaryService;
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\TestCase;

final class PendingCleaningWorkTest extends TestCase
{
    public function testPendingWorkIsScopedByCityMonthStatusAndCleaningCategories(): void
    {
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $db->executeStatement('CREATE TABLE unit (id INTEGER PRIMARY KEY, city TEXT)');
        $db->executeStatement('CREATE TABLE hk_cleanings (unit_id INTEGER, city TEXT, checkout_date TEXT, status TEXT, report_status TEXT, cleaning_type TEXT)');
        $db->executeStatement('CREATE TABLE shuttle_allocation (job_id INTEGER)');
        $db->executeStatement('CREATE TABLE service_job (id INTEGER PRIMARY KEY, unit_id INTEGER, scheduled_date TEXT, status TEXT, category_id INTEGER)');
        $db->executeStatement('CREATE TABLE hktransactions (service_job_id INTEGER, unit_id INTEGER)');
        $db->executeStatement("INSERT INTO unit VALUES (1,'Tulum'),(2,'Playa del Carmen')");
        $db->executeStatement("INSERT INTO hk_cleanings VALUES
            (1,'Playa del Carmen','2026-12-01','pending','pending','checkout'),
            (NULL,'Tulum','2026-12-31 23:59:59','pending','needs_review','checkout'),
            (1,'Tulum','2026-12-10','done','pending','checkout'),
            (1,'Tulum','2026-12-10','cancelled','pending','checkout'),
            (1,'Tulum','2026-12-10','pending','reported','checkout'),
            (1,'Tulum','2026-12-10','pending','pending','Refresh'),
            (1,'Tulum','2027-01-01','pending','pending','checkout'),
            (2,'Playa del Carmen','2026-12-01','pending','pending','checkout')");
        $db->executeStatement("INSERT INTO service_job (unit_id, scheduled_date, status, category_id) VALUES
            (1,'2026-12-01','pending',8),(1,'2026-12-31','pending',13),
            (1,'2026-12-01','done',8),(1,'2026-12-01','cancelled',8),
            (1,'2026-12-01','pending',2),(1,'2027-01-01','pending',8),
            (2,'2026-12-01','pending',8)");
        $db->executeStatement("INSERT INTO service_job VALUES (8,1,'2026-12-08','done',23)");
        $db->executeStatement('INSERT INTO shuttle_allocation VALUES (8)');
        $service = new HKMonthlySummaryService($db);
        self::assertSame(['pending' => 2, 'jobs_pending' => 3, 'done_unreported' => 1, 'jobs_done_unallocated' => 1], $service->getPendingCleaningWorkByMonth(2026, 12, 'Tulum'));
        self::assertSame(['pending' => 1, 'jobs_pending' => 1, 'done_unreported' => 0, 'jobs_done_unallocated' => 0], $service->getPendingCleaningWorkByMonth(2026, 12, 'Playa del Carmen'));
        $db->executeStatement('INSERT INTO hktransactions VALUES (3,1), (3,1)');
        self::assertSame(0, $service->getPendingCleaningWorkByMonth(2026, 12, 'Tulum')['jobs_done_unallocated']);
        self::assertSame(['pending' => 0, 'jobs_pending' => 0, 'done_unreported' => 0, 'jobs_done_unallocated' => 0], $service->getPendingCleaningWorkByMonth(2026, 11, 'Tulum'));
        $db->executeStatement("INSERT INTO service_job (unit_id, scheduled_date, status, category_id) VALUES
            (2,'2026-11-21','done',2),(2,'2026-11-30','done',2),(2,'2026-11-29','pending',2)");
        self::assertSame(['jobs_pending' => 1, 'jobs_done_unallocated' => 2], $service->getServiceJobReviewCountsByMonth(2026, 11, 'Playa del Carmen'));
    }
}

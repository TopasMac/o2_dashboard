<?php
namespace App\Tests\Service\Reports;

use App\Service\HKReconcileService;
use App\Service\Reports\CleaningResultsService;
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\TestCase;
use PHPUnit\Framework\Attributes\DataProvider;

final class PlayaReportedCleaningBalancesTest extends TestCase
{
    public function testReconciledCleaningsCountWithoutTransactionsAndWarningsExcludeReportedAndCancelled(): void
    {
        $reconciliation = $this->createMock(HKReconcileService::class);
        $base = ['status' => 'done', 'report_status' => 'reported', 'cleaning_type' => 'checkout', 'charged_cost' => '100.00', 'total_cost' => '30.00'];
        $reconciliation->expects(self::once())->method('getMonthView')->with('2026-11', 'Playa del Carmen', true)->willReturn(['rows' => [
            $base,
            array_replace($base, ['cleaning_type' => 'Refresh', 'total_cost' => '110.00']),
            array_replace($base, ['status' => 'pending']), // Historical reported status takes precedence.
            array_replace($base, ['status' => 'cancelled']),
            array_replace($base, ['report_status' => 'pending']),
            array_replace($base, ['report_status' => 'needs_review']),
            array_replace($base, ['status' => 'pending', 'report_status' => 'pending']),
        ]]);
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $db->executeStatement('CREATE TABLE unit (id INTEGER PRIMARY KEY, city TEXT, status TEXT)');
        $db->executeStatement('CREATE TABLE hk_cleanings (id INTEGER PRIMARY KEY, status TEXT, report_status TEXT, unit_id INTEGER)');
        $db->executeStatement('CREATE TABLE shuttle_allocation (job_id INTEGER)');
        $db->executeStatement('CREATE TABLE service_job (id INTEGER PRIMARY KEY, unit_id INTEGER, scheduled_date TEXT, status TEXT)');
        $db->executeStatement('CREATE TABLE hktransactions (service_job_id INTEGER, unit_id INTEGER, hk_cleaning_id INTEGER, date TEXT, city TEXT, category_id INTEGER, charged REAL, paid REAL)');
        $db->executeStatement("INSERT INTO hk_cleanings (id,status,report_status) VALUES (1,'done','reported'),(2,'done','pending'),(3,'cancelled','reported')");
        $insert = function ($cleaning, $date, $city, $category, $charged, $paid) use ($db): void {
            $db->insert('hktransactions', ['hk_cleaning_id' => $cleaning, 'date' => $date, 'city' => $city, 'category_id' => $category, 'charged' => $charged, 'paid' => $paid]);
        };
        $insert(1, '2026-11-30 23:59:59', 'Playa del Carmen', 13, 25, null);
        // Linked normal/extra transactions must not double-count reconciliation balances.
        foreach ([7, 8] as $category) $insert(1, '2026-11-15', 'Playa del Carmen', $category, 999, 0);
        foreach ([2, 3, null] as $id) $insert($id, '2026-11-15', 'Playa del Carmen', 13, 999, 0);
        $insert(1, '2026-10-31', 'Playa del Carmen', 13, 999, 0);
        $insert(1, '2026-12-01', 'Playa del Carmen', 13, 999, 0);
        $insert(1, '2026-11-15', 'Tulum', 13, 999, 0);
        $result = (new CleaningResultsService($reconciliation, $db, new \App\Service\Reports\HKMonthlySummaryService($db)))->getMonth(2026, 11);
        self::assertSame([7 => 140.0, 8 => -10.0, 13 => 25.0], $result['categories']);
        self::assertSame([7 => 2, 8 => 1, 13 => 1], $result['counts']);
        self::assertSame(155.0, $result['result']);
        self::assertSame(['done_unreported' => 2, 'pending' => 1, 'jobs_done_unallocated' => 0, 'jobs_pending' => 0], $result['warnings']);
    }
    public static function cities(): array
    {
        return [['Playa del Carmen'], ['Tulum']];
    }

    #[DataProvider('cities')]
    public function testDecemberUsesDoneAllocatedJobsAndSeparatesFinancialMonthFromWorkflowWarnings(string $city): void
    {
        $reconciliation = $this->createMock(HKReconcileService::class);
        $base = ['status' => 'done', 'report_status' => 'reported', 'cleaning_type' => 'checkout', 'charged_cost' => '100.00', 'total_cost' => '30.00'];
        $reconciliation->method('getMonthView')->willReturn(['rows' => [
            $base,
            array_replace($base, ['cleaning_type' => 'owner', 'charged_cost' => '80.00', 'total_cost' => '60.00']),
            array_replace($base, ['cleaning_type' => 'Refresh']), // No legacy extra double counting after cutover.
            array_replace($base, ['status' => 'pending', 'report_status' => 'pending']),
            array_replace($base, ['report_status' => 'needs_review']),
        ]]);
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $db->executeStatement('CREATE TABLE unit (id INTEGER PRIMARY KEY, city TEXT, status TEXT)');
        $db->executeStatement('CREATE TABLE shuttle_allocation (job_id INTEGER)');
        $db->executeStatement('CREATE TABLE service_job (id INTEGER PRIMARY KEY, unit_id INTEGER, category_id INTEGER, status TEXT, scheduled_date TEXT)');
        $db->executeStatement('CREATE TABLE hktransactions (service_job_id INTEGER, unit_id INTEGER, date TEXT, charged REAL, paid REAL)');
        $db->insert('unit', ['id' => 1, 'city' => $city]);
        $db->insert('unit', ['id' => 2, 'city' => $city === 'Tulum' ? 'Playa del Carmen' : 'Tulum']);
        $db->executeStatement("INSERT INTO service_job VALUES
            (1,1,8,'done','2026-12-01'),(2,1,13,'done','2026-12-02'),
            (3,1,8,'done','2026-12-03'),(4,1,13,'pending','2026-12-04'),
            (5,1,8,'cancelled','2026-12-05'),(6,2,8,'pending','2026-12-06'),
            (7,1,8,'done','2026-11-30'),(8,1,8,'done','2026-12-31'),
            (9,1,2,'pending','2026-12-01'),(10,1,8,'pending','2027-01-01')");
        $db->executeStatement("INSERT INTO hktransactions VALUES
            (1,1,'2026-12-01',100,30),(1,1,'2026-12-31 23:59:59',50,10),
            (1,1,'2027-01-01',999,0),(2,1,'2026-12-02',10,30),
            (4,1,'2026-12-04',999,0),(5,1,'2026-12-05',999,0),
            (7,1,'2026-12-01',999,0),(8,1,'2027-01-01',50,0)");
        $result = (new CleaningResultsService($reconciliation, $db, new \App\Service\Reports\HKMonthlySummaryService($db)))->getMonth(2026, 12, $city);
        self::assertSame([7 => 90.0, 8 => 110.0, 13 => -20.0], $result['categories']);
        self::assertSame([7 => 2, 8 => 1, 13 => 1], $result['counts']);
        self::assertSame(180.0, $result['result']);
        self::assertSame(['done_unreported' => 1, 'pending' => 1, 'jobs_done_unallocated' => 1, 'jobs_pending' => 2], $result['warnings']);
    }
}

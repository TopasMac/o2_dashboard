<?php
namespace App\Tests\Service\Reports;

use App\Service\HKReconcileService;
use App\Service\Reports\CleaningResultsService;
use App\Service\Reports\HKMonthlySummaryService;
use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;

final class CleaningTypeTotalsTest extends TestCase
{
    public function testCategoryTotalsUseReportedReconciliationChargesAndPreserveZeroAndOwnerExtra(): void
    {
        $db = $this->createMock(Connection::class);
        $db->method('fetchFirstColumn')->willReturn(['Playa del Carmen', 'Tulum']);
        $base = ['status' => 'done', 'report_status' => 'reported', 'cleaning_type' => 'checkout', 'charged_cost' => '1200', 'total_cost' => '300'];
        $reconciliation = $this->createMock(HKReconcileService::class);
        $reconciliation->expects(self::exactly(2))->method('getMonthView')->willReturnCallback(function ($month, $city, $includePending) use ($base) {
            self::assertSame('2026-11', $month);
            self::assertTrue($includePending);
            return ['rows' => $city === 'Tulum' ? [array_replace($base, ['charged_cost' => '300', 'total_cost' => '200'])] : [
                $base, // Reservation-aware fee, already resolved by HKReconcileService.
                array_replace($base, ['charged_cost' => '0', 'total_cost' => '100']), // Intentional guest zero must stay zero.
                array_replace($base, ['cleaning_type' => 'owner', 'charged_cost' => '800', 'total_cost' => '600']),
                array_replace($base, ['cleaning_type' => 'Initial', 'charged_cost' => '100', 'total_cost' => '50']),
                array_replace($base, ['report_status' => 'pending']),
                array_replace($base, ['status' => 'cancelled']),
            ]];
        });
        $totals = (new CleaningResultsService($reconciliation, $db, new HKMonthlySummaryService($db)))->getTotalsByType(2026, 11);
        self::assertSame(1500.0, $totals['checkout']);
        self::assertSame(600.0, $totals['checkout_paid']);
        self::assertSame(800.0, $totals['owner']);
        self::assertSame(600.0, $totals['owner_paid']);
        self::assertSame(100.0, $totals['extra']);
        self::assertSame(50.0, $totals['extra_paid']);
    }
    public function testWarningDetailsUseDistinctDueRecordsAndReportedRowsSupplyFinancialLines(): void
    {
        $db = $this->createMock(Connection::class);
        $db->method('fetchFirstColumn')->willReturn(['Tulum']);
        $base = ['id'=>1, 'service_date'=>'2020-11-01', 'unit_name'=>'Sample', 'city'=>'Tulum',
            'cleaning_type'=>'checkout', 'status'=>'pending', 'report_status'=>'pending', 'total_cost'=>30,
            'charged_cost'=>45, 'cost_centre'=>'HK_Tulum', 'bill_to'=>'Client'];
        $rows = [$base, $base, array_replace($base,['id'=>2,'status'=>'done']),
            array_replace($base,['id'=>3,'status'=>'cancelled']),
            array_replace($base,['id'=>4,'service_date'=>'2999-01-01']),
            array_replace($base,['id'=>5,'status'=>'done','report_status'=>'reported'])];
        $reconcile = $this->createMock(HKReconcileService::class);
        $reconcile->method('getMonthView')->willReturn(['rows'=>$rows]);
        $service = new CleaningResultsService($reconcile, $db, new HKMonthlySummaryService($db));
        $details = [];
        $totals = $service->getTotalsByType(2020, 11, null, $details);
        self::assertSame([1,2], array_column($details['warnings'], 'id'));
        self::assertSame([5], array_column($details['cleanings'], 'id'));
        self::assertEquals($totals['checkout_paid'], array_sum(array_column($details['cleanings'], 'paid')));
        self::assertEquals($totals['checkout'], array_sum(array_column($details['cleanings'], 'charged')));
    }

    public function testDecemberExtraAllocationsAreScopedToTheRequestedCity(): void
    {
        $db = \Doctrine\DBAL\DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $db->executeStatement('CREATE TABLE unit (id INTEGER PRIMARY KEY, city TEXT, status TEXT)');
        $db->executeStatement('CREATE TABLE shuttle_allocation (job_id INTEGER)');
        $db->executeStatement('CREATE TABLE service_job (id INTEGER PRIMARY KEY, unit_id INTEGER, category_id INTEGER, status TEXT, scheduled_date TEXT)');
        $db->executeStatement('CREATE TABLE hktransactions (service_job_id INTEGER, unit_id INTEGER, date TEXT, charged REAL, paid REAL)');
        $db->executeStatement("INSERT INTO unit (id,city) VALUES (1,'Playa del Carmen'),(2,'Tulum')");
        $db->executeStatement("INSERT INTO service_job VALUES (1,1,8,'done','2026-12-01'),(2,2,8,'done','2026-12-01')");
        $db->executeStatement("INSERT INTO hktransactions VALUES (1,1,'2026-12-01',200,150),(2,2,'2026-12-01',100,40)");
        $reconciliation = $this->createMock(HKReconcileService::class);
        $reconciliation->method('getMonthView')->willReturn(['rows' => []]);
        $service = new CleaningResultsService($reconciliation, $db, new HKMonthlySummaryService($db));
        $tulum = $service->getTotalsByType(2026, 12, 'Tulum');
        self::assertSame(100.0, $tulum['extra']);
        self::assertSame(40.0, $tulum['extra_paid']);
        $playa = $service->getTotalsByType(2026, 12, 'Playa del Carmen');
        self::assertSame(200.0, $playa['extra']);
        self::assertSame(150.0, $playa['extra_paid']);
    }
}

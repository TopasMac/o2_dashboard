<?php

namespace App\Tests\Service\Reports;

use App\Controller\Reports\O2MonthlyResultsController;
use App\Service\HKReconcileService;
use App\Service\Reports\{CleaningResultsService, DashboardMonthSummaryService, HKMonthlySummaryService, O2MonthlySummaryService};
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\Container;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Security\Core\Authorization\AuthorizationCheckerInterface;

final class AlorFinancialResultsTest extends TestCase
{
    public static function periods(): iterable
    {
        yield 'before Service Job cutover, all cities' => [11, null];
        yield 'after cutover, selected city' => [12, 'Playa del Carmen'];
    }

    #[DataProvider('periods')]
    public function testMonthlyBreakdownAndConsolidatedContribution(int $month, ?string $city): void
    {
        $db = DriverManager::getConnection(['driver'=>'pdo_sqlite', 'memory'=>true]);
        $pdo = $db->getNativeConnection();
        $pdo->sqliteCreateFunction('LAST_DAY', static fn ($date) => date('Y-m-t', strtotime($date)));
        $pdo->sqliteCreateFunction('DATE_FORMAT', static fn ($date, $format) => substr($date, 0, 10));
        foreach ([
            'unit (id INTEGER PRIMARY KEY, unit_name TEXT, city TEXT, status TEXT)',
            'hktransactions (id INTEGER PRIMARY KEY, unit_id INTEGER, hk_cleaning_id INTEGER, service_job_id INTEGER, category_id INTEGER, date TEXT, description TEXT, city TEXT, cost_centre TEXT, allocation_target TEXT, charged REAL, paid REAL)',
            'hk_cleanings (id INTEGER PRIMARY KEY, unit_id INTEGER, status TEXT, report_status TEXT, city TEXT, checkout_date TEXT, o2_collected_fee REAL, bill_to TEXT)',
            'service_job (id INTEGER PRIMARY KEY, unit_id INTEGER, scheduled_date TEXT, category_id INTEGER, status TEXT, description TEXT, provider_id INTEGER)',
            'transaction_category (id INTEGER, name TEXT)', 'service_providers (id INTEGER, name TEXT)', 'shuttle_allocation (job_id INTEGER)',
            'employee (id INTEGER, short_name TEXT)', 'employee_financial_ledger (id INTEGER, employee_id INTEGER, type TEXT, amount REAL, period_start TEXT, period_end TEXT, cost_centre TEXT, area TEXT, city TEXT)',
        ] as $table) $db->executeStatement('CREATE TABLE '.$table);
        $date = "2026-$month-10";
        $reported = [];
        foreach ([1=>'Active', 2=>' Alor '] as $id=>$status) {
            $unit = ['unit_name'=>"Unit $id", 'city'=>'Playa del Carmen'];
            $db->insert('unit', $unit + ['id'=>$id, 'status'=>$status]);
            $transaction = ['date'=>$date, 'city'=>$unit['city'], 'charged'=>90, 'paid'=>40];
            $db->insert('hktransactions', $transaction + ['id'=>$id, 'unit_id'=>$id, 'category_id'=>3]);
            $db->insert('hk_cleanings', ['id'=>$id, 'unit_id'=>$id, 'checkout_date'=>$date, 'status'=>'done', 'report_status'=>'reported', 'bill_to'=>'CLIENT','o2_collected_fee'=>60]);
            $reported[] = $unit + ['id'=>$id, 'unit_status'=>$status, 'cleaning_type'=>'checkout','service_date'=>$date, 'status'=>'done','report_status'=>'reported','charged_cost'=>60,'total_cost'=>20,'cost_centre'=>'HK_Playa','bill_to'=>'CLIENT'];
            $db->insert('service_job', ['id'=>$id, 'unit_id'=>$id, 'category_id'=>8, 'scheduled_date'=>$date, 'status'=>'done']);
            if ($month === 12) {
                $db->insert('hktransactions', $transaction + ['id'=>10+$id, 'unit_id'=>$id, 'service_job_id'=>$id, 'category_id'=>8]);
            } else {
                // The linen posting is linked to its unit through the cleaning alone.
                $db->insert('hktransactions', $transaction + ['id'=>10+$id, 'hk_cleaning_id'=>$id, 'category_id'=>13]);
            }
            $db->insert('service_job', ['id'=>20+$id, 'unit_id'=>$id, 'category_id'=>8, 'scheduled_date'=>$date, 'status'=>'pending']);
        }
        // These historical rows have no direct unit. Only the first is genuinely company-level.
        $db->insert('hktransactions', ['id'=>30, 'category_id'=>3, 'date'=>$date, 'city'=>'Playa del Carmen', 'charged'=>7, 'paid'=>2]);
        $db->insert('service_job', ['id'=>32, 'unit_id'=>2, 'category_id'=>3, 'status'=>'done', 'scheduled_date'=>$date]);
        $db->insert('hktransactions', ['id'=>31, 'service_job_id'=>32, 'category_id'=>3, 'date'=>$date, 'city'=>'Playa del Carmen', 'charged'=>700, 'paid'=>200]);
        $db->insert('employee_financial_ledger', ['id'=>99,'type'=>'salary','amount'=>15,'period_start'=>$date,'period_end'=>$date,'cost_centre'=>'HK_General']);
        $reconcile = $this->createStub(HKReconcileService::class);
        $reconcile->method('getMonthView')->willReturnCallback(static fn ($period, $city) => ['rows'=>$city === 'Playa del Carmen' ? $reported : []]);
        $hk = new HKMonthlySummaryService($db);
        $clean = new CleaningResultsService($reconcile, $db, $hk);
        $o2 = $this->createStub(O2MonthlySummaryService::class);
        $o2->method('getMonthlySummary')->willReturn(['financialTotals'=>['income'=>0,'expenses'=>0],'commissionTotals'=>[]]);
        $dashboard = $this->createStub(DashboardMonthSummaryService::class);
        $controller = new O2MonthlyResultsController();
        $container = new Container();
        $auth = $this->createStub(AuthorizationCheckerInterface::class);
        $auth->method('isGranted')->willReturn(true);
        $container->set('security.authorization_checker', $auth);
        $controller->setContainer($container);
        $read = fn (string $scope) => json_decode($controller->monthlyResults(new Request(['year'=>2026,'month'=>$month,'city'=>$city,'scope'=>$scope]), $o2, $hk, $clean, $dashboard)->getContent(), true, flags: JSON_THROW_ON_ERROR);

        $unfiltered = array_column($hk->getCleaningsByMonth(2026, $month, $city), null, 'id');
        self::assertSame(' Alor ', $unfiltered[2]['unit_status']);
        $report = $read('hk')['data'];
        $lines = $report['financialLines'];
        $ids = array_column(array_filter($lines, static fn ($line) => $line['source'] === 'transaction'), 'id');
        self::assertEqualsCanonicalizing([1,11,30], $ids);
        self::assertSame([1], array_values(array_column(array_filter($lines, static fn ($line) => $line['source'] === 'cleaning'), 'id')));
        self::assertEquals(247, array_sum(array_column($lines, 'charged')));
        self::assertEquals(117, array_sum(array_column($lines, 'paid')));
        self::assertEquals(['income'=>247,'expenses'=>117], $report['financialTotals']);
        self::assertEquals($report['financialTotals'], $read('overview')['housekeepers']);
        self::assertEquals(130, $read('all')['data']['summary']['hk_balance']);
        self::assertEquals(90, $report['summary']['playa_cleanings']['result']);
        self::assertEquals(60, $report['summary']['playa_cleanings']['charged']);
        self::assertEquals(1, $report['summary']['playa_cleanings']['warnings']['jobs_pending']);
        self::assertNotContains(22, array_column($report['jobWarnings'], 'id'));
    }
}

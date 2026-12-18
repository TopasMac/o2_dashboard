<?php

namespace App\Tests\Service\Reports;

use App\Controller\Reports\O2MonthlyResultsController;
use App\Service\HKReconcileService;
use App\Service\Reports\{BookingMonthSliceMetricsService, CleaningResultsService, DashboardMonthSummaryService, HKMonthlySummaryService, O2MonthlySummaryService};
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
        $pdo->sqliteCreateFunction('DATE_FORMAT', static fn ($date, $format) => substr((string) $date, 0, $format === '%Y-%m' ? 7 : 10));
        $pdo->sqliteCreateFunction('CONCAT', static fn (...$args) => implode('', $args));
        foreach ([
            'all_bookings (id INTEGER PRIMARY KEY, unit_id INTEGER, unit_name TEXT, city TEXT, status TEXT, guests INTEGER, source TEXT, guest_type TEXT, check_in TEXT, check_out TEXT, confirmed_at TEXT, cancellation_commission_checked INTEGER, payout REAL, confirmation_code TEXT, guest_name TEXT, cleaning_fee REAL, tax_amount REAL, net_payout REAL, commission_value REAL, commission_base REAL, client_income REAL, o2_total REAL, room_fee REAL)',
            'booking_month_slice (id INTEGER PRIMARY KEY, booking_id INTEGER, unit_id INTEGER, year_month TEXT, nights_in_month INTEGER, payout_in_month REAL, room_fee_in_month REAL, o2_commission_in_month REAL, net_payout_in_month REAL, owner_payout_in_month REAL)',
            'o2transactions (id INTEGER PRIMARY KEY, category_id INTEGER, cost_centre TEXT, type TEXT, description TEXT, amount REAL, date TEXT)',
            'reviews_airbnb_rating (date TEXT, check_out TEXT, rating INTEGER)',
            'unit (id INTEGER PRIMARY KEY, unit_name TEXT, city TEXT, status TEXT, type TEXT, date_started TEXT, date_ended TEXT, payment_type TEXT)',
            'hktransactions (id INTEGER PRIMARY KEY, unit_id INTEGER, owners2_expense_id INTEGER, hk_cleaning_id INTEGER, service_job_id INTEGER, category_id INTEGER, date TEXT, description TEXT, city TEXT, cost_centre TEXT, allocation_target TEXT, charged REAL, paid REAL)',
            'hk_cleanings (id INTEGER PRIMARY KEY, unit_id INTEGER, status TEXT, report_status TEXT, city TEXT, checkout_date TEXT, o2_collected_fee REAL, bill_to TEXT)',
            'service_job (id INTEGER PRIMARY KEY, unit_id INTEGER, scheduled_date TEXT, category_id INTEGER, status TEXT, description TEXT, provider_id INTEGER)',
            'transaction_category (id INTEGER, name TEXT)', 'service_providers (id INTEGER, name TEXT)', 'shuttle_allocation (id INTEGER, job_id INTEGER, posting_id INTEGER)',
            'employee (id INTEGER, short_name TEXT)', 'employee_financial_ledger (id INTEGER, division TEXT, entry_date TEXT, employee_id INTEGER, type TEXT, amount REAL, period_start TEXT, period_end TEXT, cost_centre TEXT, area TEXT, city TEXT)',
        ] as $table) $db->executeStatement('CREATE TABLE '.$table);
        $date = "2026-$month-10";
        $reported = [];
        foreach ([1=>'Active', 2=>' Alor '] as $id=>$status) {
            $unit = ['unit_name'=>"Unit $id", 'city'=>'Playa del Carmen'];
            $db->insert('unit', $unit + ['id'=>$id, 'status'=>$status, 'date_started'=>"2026-$month-01",'payment_type'=>'Owners2','type'=>"Type $id"]);
            $db->insert('all_bookings', ['id'=>$id, 'unit_id'=>$id, 'status'=>'Past', 'guests'=>3*$id,
                'source'=>$id === 1 ? 'Airbnb' : 'Private', 'check_in'=>$date, 'check_out'=>"2026-$month-13",'payout'=>300*$id]);
            $db->insert('booking_month_slice', ['id'=>$id, 'booking_id'=>$id, 'unit_id'=>$id, 'year_month'=>"2026-$month",
                'nights_in_month'=>3, 'payout_in_month'=>300*$id,'o2_commission_in_month'=>35*$id,'net_payout_in_month'=>270*$id]);
            $db->insert('o2transactions', ['id'=>$id,'type'=>'Gasto','amount'=>5*$id,'date'=>$date]);

            $db->insert('o2transactions', ['id'=>10+$id, 'type'=>'Ingreso', 'amount'=>8*$id, 'date'=>$date]);
            $db->insert('shuttle_allocation', ['id'=>$id, 'job_id'=>$id, 'posting_id'=>10+$id]);

            $transaction = ['date'=>$date, 'city'=>$unit['city'], 'charged'=>90, 'paid'=>40];
            $db->insert('hktransactions', $transaction + ['id'=>$id, 'unit_id'=>$id, 'category_id'=>3, 'owners2_expense_id'=>$id]);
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
        $db->insert('o2transactions', ['id'=>30, 'type'=>'Gasto', 'amount'=>2, 'date'=>$date]);
        // These historical rows have no direct unit. Only the first is genuinely company-level.
        $db->insert('hktransactions', ['id'=>30, 'category_id'=>3, 'date'=>$date, 'city'=>'Playa del Carmen', 'charged'=>7, 'paid'=>2]);
        $db->insert('service_job', ['id'=>32, 'unit_id'=>2, 'category_id'=>3, 'status'=>'done', 'scheduled_date'=>$date]);
        $db->insert('hktransactions', ['id'=>31, 'service_job_id'=>32, 'category_id'=>3, 'date'=>$date, 'city'=>'Playa del Carmen', 'charged'=>700, 'paid'=>200]);
        $db->insert('employee_financial_ledger', ['id'=>99,'type'=>'salary','amount'=>15,'period_start'=>$date,'period_end'=>$date,'cost_centre'=>'HK_General']);
        $reconcile = $this->createStub(HKReconcileService::class);
        $reconcile->method('getMonthView')->willReturnCallback(static fn ($period, $city) => ['rows'=>$city === 'Playa del Carmen' ? $reported : []]);
        $hk = new HKMonthlySummaryService($db);
        $clean = new CleaningResultsService($reconcile, $db, $hk);
        $metrics = new BookingMonthSliceMetricsService($db);
        $o2 = new O2MonthlySummaryService($db, $metrics);
        $dashboard = new DashboardMonthSummaryService($db, $metrics);
        $controller = new O2MonthlyResultsController();
        $container = new Container();
        $auth = $this->createStub(AuthorizationCheckerInterface::class);
        $auth->method('isGranted')->willReturn(true);
        $container->set('security.authorization_checker', $auth);
        $controller->setContainer($container);
        $read = fn (string $scope) => json_decode($controller->monthlyResults(new Request(['year'=>2026,'month'=>$month,'city'=>$city,'scope'=>$scope, 'includeBookings'=>'1']), $o2, $hk, $clean, $dashboard)->getContent(), true, flags: JSON_THROW_ON_ERROR);

        $hausin = $read('owners2')['data'];
        self::assertEquals(35, $hausin['commissionTotals']['overall']);
        self::assertEquals(['Playa del Carmen'=>35], $hausin['commissionTotals']['byCity']);
        self::assertSame([1], array_column($hausin['commissionByUnit'], 'unit_id'));
        foreach (['commissionByCity','commissionBySource','commissionBySourceCity'] as $key) {
            self::assertEquals([35], array_column($hausin[$key], 'o2_commission'));
        }
        self::assertSame([1], array_column($hausin['bookings'], 'id'));
        self::assertSame([1], array_column($hausin['slices'], 'id'));
        self::assertEquals(270, $hausin['payoutTotals']['net_payout']);
        self::assertEquals(['income'=>43,'expenses'=>7], $hausin['financialTotals']);
        $overview = $read('overview');
        self::assertEquals($hausin['financialTotals'], $overview['hausin']);
        self::assertEquals(166, $read('all')['data']['summary']['net']);
        $cards = $overview['commercial'];
        self::assertEquals(['Playa del Carmen'=>1], $cards['active']);
        self::assertSame(['Unit 1'], array_column($cards['recordedChanges'], 'unit_name'));
        self::assertSame(['Type 1'], $cards['unitTypes']);
        self::assertSame(1, $cards['arrivals']['reservations']);
        self::assertSame(3, $cards['arrivals']['guests']);
        self::assertSame(3, $cards['arrivals']['guestsAirbnb']);
        self::assertSame(0, $cards['arrivals']['commercial_private']);
        self::assertEquals(300, $cards['gross']['total']);
        self::assertEquals(3 / ($month === 11 ? 30 : 31), $cards['occupancy']['overall']);
        self::assertEquals([['channel'=>'Airbnb','gross'=>300,'commissions'=>35]], $cards['channelAmounts']);
        self::assertEquals(105, array_sum(array_column($metrics->getCommissionByUnit("2026-$month"), 'o2_commission')));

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

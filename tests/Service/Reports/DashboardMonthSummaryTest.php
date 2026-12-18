<?php

namespace App\Tests\Service\Reports;

use App\Service\Reports\BookingMonthSliceMetricsService;
use App\Service\Reports\DashboardMonthSummaryService;
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\TestCase;

final class DashboardMonthSummaryTest extends TestCase
{
    public function testArrivalCountsAndFullCapacityOccupancy(): void
    {
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        foreach ([
            'unit (id INTEGER, city TEXT, status TEXT, date_started TEXT, date_ended TEXT, client_id INTEGER, payment_type TEXT)',
            'all_bookings (id INTEGER, source TEXT, guest_type TEXT, status TEXT, guests INTEGER, check_in TEXT, check_out TEXT, confirmed_at TEXT)',
            'booking_month_slice (booking_id INTEGER, unit_id INTEGER, year_month TEXT, nights_in_month INTEGER, payout_in_month REAL, city TEXT, o2_commission_in_month REAL)',
            'o2transactions (type TEXT, amount REAL, date TEXT)',
            'employee_financial_ledger (amount REAL, type TEXT, division TEXT, period_start TEXT, period_end TEXT)',
            'reviews_airbnb_rating (date TEXT, rating INTEGER, unit_id INTEGER, airbnb_review_id TEXT UNIQUE, check_out TEXT)',
            'review_action (reservation_id INTEGER, status TEXT)',
        ] as $schema) {
            $db->executeStatement('CREATE TABLE ' . $schema);
        }
        for ($id = 1; $id <= 10; ++$id) {
            $db->insert('unit', ['id' => $id, 'city' => 'Tulum', 'status' => 'Active']);
        }
        $db->executeStatement("INSERT INTO all_bookings VALUES
            (1,'Airbnb',NULL,'Ongoing',3,'2026-11-29','2026-12-03',NULL),
            (2,'Airbnb',NULL,'Upcoming',4,'2026-12-01','2026-12-04',NULL),
            (3,'Owners2','Hold','Active',2,'2026-12-06','2026-12-08',NULL),
            (4,'Private','Block','Active',1,'2026-12-09','2026-12-12',NULL),
            (5,'Hold','Hold','Upcoming',2,'2026-12-31','2027-01-02','2026-12-28'),
            (6,'Private','New','Canceled',2,'2026-12-18','2026-12-20',NULL),
            (7,'Private','New','Upcoming',5,'2027-01-01','2027-01-04',NULL)");
        $db->executeStatement("INSERT INTO booking_month_slice (booking_id,unit_id,year_month,nights_in_month) VALUES
            (1,1,'2026-12',2),(2,1,'2026-12',3),(3,1,'2026-12',2),(4,1,'2026-12',3),(5,1,'2026-12',1)");
        $db->executeStatement('ALTER TABLE all_bookings ADD unit_id INTEGER DEFAULT 1');
        $db->executeStatement("UPDATE unit SET payment_type = 'Owners2' WHERE id = 1");
        $db->executeStatement("UPDATE booking_month_slice SET payout_in_month = 300 WHERE booking_id = 2");
        $metrics = $this->createStub(BookingMonthSliceMetricsService::class);
        $db->executeStatement("INSERT INTO reviews_airbnb_rating (date, rating, unit_id, airbnb_review_id) VALUES
            ('2026-11-30', 2, 1, '1'), ('2026-12-01', 5, NULL, '9900000000000000701'),
            ('2026-12-10', 5, 1, '3'), ('2026-12-31', 4, 1, '4'), ('2027-01-01', 1, 1, '5')");
        $db->executeStatement("UPDATE reviews_airbnb_rating SET check_out = '2026-12-31' WHERE airbnb_review_id = '5'");
        $db->executeStatement("UPDATE reviews_airbnb_rating SET check_out = '2026-11-30' WHERE rating = 5");
        $periods = (new DashboardMonthSummaryService($db, $metrics))->getDashboardMonthSummary('2026-12')['periods'];
        $dec = $periods['dec'];
        self::assertSame(['average' => 4.67, 'count' => 3, 'byStar' => [1 => 0, 2 => 0, 3 => 0, 4 => 1, 5 => 2]], $dec['airbnbRatings']);
        self::assertSame(1, $periods['nov']['airbnbRatings']['byStar'][2]);
        self::assertNull($periods['oct']['airbnbRatings']['average']);
        self::assertSame(0, $periods['oct']['airbnbRatings']['count']);
        self::assertSame(2, $dec['reservationsTulum']);
        self::assertSame(6, $dec['guestsTulum']);
        self::assertSame(0, $dec['guestsPlaya']);
        self::assertSame(300.0, $dec['grossEarningsTulum']);
        self::assertSame(0.0, $dec['grossEarningsPlaya']);
        self::assertSame(2, $dec['reservations']);
        self::assertSame(6, $dec['guests']);
        self::assertSame(1, $dec['reservationsAirbnb']);
        self::assertSame(1, $dec['reservationsPrivate']);
        self::assertEqualsWithDelta(6 / 310, $dec['occupancy']['overall'], 0.000001);
        self::assertSame($dec['occupancy']['overall'], $dec['occupancy']['tulum']);
        self::assertNull($dec['occupancy']['playa']);
        self::assertSame(3, $periods['ytd']['reservations']);
        self::assertSame(9, $periods['ytd']['guests']);
        self::assertEqualsWithDelta(6 / 3650, $periods['ytd']['occupancy']['overall'], 0.000001);
        $db->executeStatement('ALTER TABLE unit ADD type TEXT');
        $db->executeStatement('ALTER TABLE unit ADD unit_name TEXT');
        $db->insert('all_bookings', ['id'=>8, 'source'=>'Private', 'guest_type'=>'Owner', 'guests'=>3, 'check_in'=>'2026-12-02', 'status'=>'Past']);
        $db->insert('all_bookings', ['id'=>9, 'source'=>'Unknown', 'guests'=>2, 'check_in'=>'2026-12-02', 'status'=>'Past']);
        $db->insert('all_bookings', ['id'=>10, 'source'=>'Private', 'guest_type'=>' Client ', 'guests'=>4, 'check_in'=>'2026-12-02', 'status'=>'Past']);
        $overview = (new DashboardMonthSummaryService($db, $metrics))->commercialOverview('2026-12');
        $db->insert('unit', ['unit_name'=>'Started', 'date_started'=>'2025-11-01', 'date_ended'=>'2025-12-01']);
        $db->insert('unit', ['unit_name'=>'Both', 'date_started'=>'2025-11-03', 'date_ended'=>'2025-11-30']);
        // December checkout published in January plus one December publication without checkout.
        self::assertSame(2, $overview['airbnbRatings']['count']);
        self::assertSame(2.5, $overview['airbnbRatings']['average']);
        $empty = (new DashboardMonthSummaryService($db, $metrics))->commercialOverview('2025-11')['airbnbRatings'];
        self::assertSame(0, $empty['count']);
        self::assertNull($empty['average']);
        $changes = (new DashboardMonthSummaryService($db, $metrics))->commercialOverview('2025-11')['recordedChanges'];
        self::assertCount(2, array_filter(array_column($changes, 'date_started')));
        self::assertSame(['2025-11-30'], array_values(array_filter(array_column($changes, 'date_ended'))));
        $db->insert('unit', ['city'=>'Tulum', 'status'=>'Inactive', 'date_started'=>'2025-11-30']);
        $db->insert('unit', ['city'=>'Tulum', 'status'=>'Active', 'date_started'=>'2025-12-01']);
        $closing = (new DashboardMonthSummaryService($db, $metrics))->commercialOverview('2025-11')['active'];
        self::assertEquals(['Unknown'=>1, 'Tulum'=>1], $closing);
        self::assertSame(4, $overview['arrivals']['reservations']);
        self::assertSame(1, $overview['arrivals']['owners']);
        self::assertSame(1, $overview['arrivals']['commercial_private']);
        self::assertSame(1, $overview['arrivals']['commercial_airbnb']);
        self::assertSame($dec['occupancy'], $overview['occupancy']);
        self::assertSame($dec['grossEarnings'], $overview['gross']['total']);
    }
}

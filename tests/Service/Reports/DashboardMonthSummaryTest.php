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
        $periods = (new DashboardMonthSummaryService($db, $metrics))->getDashboardMonthSummary('2026-12')['periods'];
        $dec = $periods['dec'];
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
    }
}

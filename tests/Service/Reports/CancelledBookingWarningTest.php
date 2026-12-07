<?php
namespace App\Tests\Service\Reports;

use App\Service\Reports\BookingMonthSliceMetricsService;
use App\Service\Reports\O2MonthlySummaryService;
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\TestCase;

final class CancelledBookingWarningTest extends TestCase
{
    public function testFlagsOnlyRelevantCancelledReservationsWithNonzeroAmountsWithoutDuplicatesOrWrites(): void
    {
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $db->executeStatement('CREATE TABLE unit (id INTEGER PRIMARY KEY, unit_name TEXT)');
        $db->executeStatement('CREATE TABLE booking_month_slice (booking_id INTEGER, year_month TEXT)');
        $db->executeStatement('CREATE TABLE all_bookings (id INTEGER PRIMARY KEY, unit_id INTEGER, unit_name TEXT, confirmation_code TEXT, guest_name TEXT, check_in TEXT, check_out TEXT, status TEXT, payout REAL, cleaning_fee REAL, tax_amount REAL, net_payout REAL, commission_value REAL, commission_base REAL, client_income REAL, o2_total REAL, room_fee REAL)');
        $base = ['guest_name' => 'Test Guest', 'unit_id' => 1, 'unit_name' => 'Historical name', 'check_in' => '2026-11-05', 'check_out' => '2026-11-08', 'status' => 'Cancelled'];
        foreach ([
            1 => ['payout' => 100], 2 => ['cleaning_fee' => 20, 'status' => ' canceled '],
            3 => [], 4 => ['payout' => 100, 'status' => 'Past'],
            5 => ['commission_value' => 10], 6 => ['client_income' => -15],
            7 => ['payout' => 50, 'check_in' => '2026-10-01', 'check_out' => '2026-10-03'],
            8 => ['payout' => 60, 'check_in' => '2026-10-20', 'check_out' => '2026-11-01'],
            9 => ['payout' => 70, 'check_in' => '2026-10-01', 'check_out' => '2026-10-03'],
        ] as $id => $values) $db->insert('all_bookings', ['id' => $id] + array_replace($base, $values));
        $db->executeStatement("INSERT INTO unit VALUES (1,'Current unit')");
        $db->executeStatement("INSERT INTO booking_month_slice VALUES (9,'2026-11'),(9,'2026-11')");
        $service = new O2MonthlySummaryService($db, new BookingMonthSliceMetricsService($db));
        $rows = $service->getCancelledBookingsWithAmounts(2026,11);
        self::assertSame([9,1,2,5,6], array_column($rows, 'id'));
        self::assertSame('Test Guest', $rows[0]['guest_name']);
        self::assertSame('Current unit', $rows[0]['unit_name']);
        self::assertSame(9, (int) $db->fetchOne('SELECT COUNT(*) FROM all_bookings'));
        self::assertEquals(100, $db->fetchOne('SELECT payout FROM all_bookings WHERE id = 1'));
        $db->update('all_bookings', ['payout' => 0, 'cleaning_fee' => 20], ['id' => 1]);
        self::assertNotContains(1, array_column($service->getCancelledBookingsWithAmounts(2026,11), 'id'));
        self::assertSame([], $service->getCancelledBookingsWithAmounts(2026,12));
    }
}

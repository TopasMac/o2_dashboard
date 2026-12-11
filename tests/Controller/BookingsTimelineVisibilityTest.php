<?php

namespace App\Tests\Controller;

use App\Controller\BookingsTimelineController;
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;

final class BookingsTimelineVisibilityTest extends TestCase
{
    public function testCalendarVisibilityAcrossUnitsAndStatusFilters(): void
    {
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $db->executeStatement('CREATE TABLE unit (id INTEGER, type TEXT, city TEXT, status TEXT)');
        $db->executeStatement('CREATE TABLE hk_cleanings (unit_id INTEGER, status TEXT, cleaning_type TEXT, booking_id INTEGER, reservation_code TEXT)');
        $db->executeStatement("CREATE TABLE all_bookings (id INTEGER, unit_id INTEGER, unit_name, guest_name,
            guests, check_in, check_out, status, reservation_code, confirmation_code, payout, cleaning_fee, notes, check_in_notes,
            check_out_notes, commission_base, commission_percent, payment_method, is_paid, guest_type,
            hold_expires_at, hold_policy, booking_date, source, confirmed_at)");
        foreach ([1, 2] as $unit) {
            $db->insert('unit', ['id' => $unit, 'status' => 'Active']);
            foreach ([
                ['Hold', 'Expired', null], ['Hold', 'Cancelled', null], ['Hold', 'Hold', '2000-01-01'],
                ['Block', 'Canceled', null], ['Block', 'Expired', '2000-01-01'], ['Hold', 'Hold', null],
                ['Hold', 'Hold', '2999-01-01'], ['Block', 'Block', null], ['New', 'Confirmed', null],
                ['Hold', 'Active', '2000-01-01'],
            ] as $index => [$type, $status, $expiry]) {
                $db->insert('all_bookings', ['id' => $unit * 10 + $index, 'unit_id' => $unit,
                    'source' => 'Owners2', 'guest_type' => $type, 'status' => $status,
                    'confirmed_at' => $index === 9 ? '1999-12-31' : null,
                    'hold_expires_at' => $expiry, 'check_in' => '2026-11-24', 'check_out' => '2027-02-17']);
            }
        }
        $db->update('all_bookings', ['cleaning_fee' => 850, 'reservation_code' => 'LEGACY'], ['id' => 18]);
        $db->insert('hk_cleanings', ['unit_id' => 1, 'status' => 'cancelled', 'cleaning_type' => 'checkout', 'reservation_code' => 'LEGACY']);
        $db->insert('hk_cleanings', ['unit_id' => 2, 'status' => 'cancelled', 'cleaning_type' => 'refresh', 'booking_id' => 28]);
        $controller = new BookingsTimelineController($db);
        foreach (['__invoke', 'calendarByUnit'] as $method) {
            foreach ([1, 2] as $unit) {
                foreach (['' => [4, 5, 6, 7, 8, 9], 'all' => [4, 5, 6, 7, 8, 9], 'Expired' => [4], 'Cancelled' => []] as $filter => $visible) {
                    $request = new Request(['unitId' => $unit, 'start' => '2026-12-01', 'end' => '2026-12-31', 'status' => $filter]);
                    $rows = json_decode($controller->$method($request)->getContent(), true, flags: JSON_THROW_ON_ERROR);
                    if ($filter === '') {
                        $reservation = array_column($rows, null, 'id')[$unit * 10 + 8];
                        self::assertSame($unit === 1, (bool) $reservation['cleaning_fee_waived']);
                        if ($unit === 1) self::assertEquals(850, $reservation['cleaning_fee']);
                        $converted = array_column($rows, null, 'id')[$unit * 10 + 9] ?? [];
                        self::assertSame('Private', $converted['source'] ?? null);
                        if ($method === '__invoke') {
                            self::assertSame('Private', $converted['source_normalized']);
                            self::assertSame('New', $converted['guest_type']);
                        }
                    }
                    self::assertEqualsCanonicalizing(array_map(fn ($id) => $unit * 10 + $id, $visible), array_column($rows, 'id'));
                }
            }
        }
        self::assertEquals(20, $db->fetchOne('SELECT COUNT(*) FROM all_bookings'));
    }
}

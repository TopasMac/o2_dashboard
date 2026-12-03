<?php

namespace App\Tests\Service;

use App\Service\ConflictAlertIdentity;
use PHPUnit\Framework\TestCase;

final class ConflictAlertIdentityTest extends TestCase
{
    public function testIdentityChangesWithConflictEvidenceButNotSyncTimeOrUserDetails(): void
    {
        $alert = ['bookingId' => 42, 'unitId' => 7, 'conflictType' => 'date_mismatch', 'dateSyncStatus' => 'conflict', 'overlapWarning' => false,
            'bookingCheckIn' => new \DateTimeImmutable('2026-11-01'), 'bookingCheckOut' => new \DateTimeImmutable('2026-11-05'),
            'icalCheckIn' => null, 'icalCheckOut' => null, 'icalEventId' => null, 'icalReservationCode' => null];
        $key = ConflictAlertIdentity::forAlert($alert);
        self::assertTrue(ConflictAlertIdentity::isValid($key));
        self::assertSame($key, ConflictAlertIdentity::forAlert($alert + ['lastIcalSyncAt' => new \DateTimeImmutable(), 'guestName' => 'Changed name', 'reservationUrl' => 'https://dashboard.myhausin.com']));
        foreach ([['bookingCheckOut' => new \DateTimeImmutable('2026-11-06')], ['icalCheckIn' => new \DateTimeImmutable('2026-11-02')], ['conflictType' => 'overlap', 'overlapWarning' => true], ['bookingId' => 43], ['unitId' => 8], ['icalEventId' => 10]] as $change) {
            self::assertNotSame($key, ConflictAlertIdentity::forAlert(array_replace($alert, $change)));
        }
        self::assertFalse(ConflictAlertIdentity::isValid('booking-ical-conflict-42'));
        self::assertFalse(ConflictAlertIdentity::isValid('booking-conflict:42:unknown:'.str_repeat('a', 32)));
    }
}

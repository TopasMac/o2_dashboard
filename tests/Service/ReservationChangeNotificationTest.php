<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Service\{NotificationClock, NotificationImporter, NotificationStore};
use App\Tests\Support\NotificationDatabase;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class ReservationChangeNotificationTest extends TestCase
{
    public static function combinations(): array
    {
        return ['dates' => [true, false], 'guests' => [false, true], 'both' => [true, true]];
    }

    private static function payload(bool $dates, bool $guests): array
    {
        $id = '990000000000000001';
        return array_replace(NotificationDatabase::payload($id), [
            'notification_type' => 'reservation_change_requested',
            'listing_name' => 'Synthetic Listing',
            'has_date_change' => $dates,
            'original_dates' => $dates ? '1 Dec 2026 - 8 Dec 2026' : null,
            'requested_dates' => $dates ? '1 Dec 2026 - 11 Dec 2026' : null,
            'has_guest_change' => $guests,
            'original_guests' => $guests ? '2 adults' : null,
            'requested_guests' => $guests ? '3 adults' : null,
            'action_url' => 'https://www.airbnb.com/reservation/alteration/'.$id,
            'received_at' => '2026-12-04T21:15:42Z',
        ]);
    }

    #[DataProvider('combinations')]
    public function testImportRetryAndConflict(bool $dates, bool $guests): void
    {
        $store = new NotificationStore(NotificationDatabase::create(), new NotificationClock());
        $importer = new NotificationImporter($store, 1);
        $payload = self::payload($dates, $guests);
        unset($payload['booking_dates']);
        [$status, $created] = $importer->import($payload);
        self::assertSame(201, $status);
        $saved = $store->inbox(1, 'active', 1, 25)['items'][0];
        self::assertSame('high', $saved['priority']);
        self::assertEquals($payload, $saved['payload']);
        self::assertTrue($store->mark(1, [$created['id']], 'archive'));
        [$status, $duplicate] = $importer->import(array_reverse($payload, true));
        self::assertSame(200, $status);
        self::assertSame($created['id'], $duplicate['id']);
        $changed = array_replace($payload, [$dates ? 'requested_dates' : 'requested_guests' => 'Different request']);
        self::assertSame(409, $importer->import($changed)[0]);
        self::assertEquals($payload, $store->inbox(1, 'archived', 1, 25)['items'][0]['payload']);
        self::assertTrue($store->mark(1, [$created['id']], 'restore'));
    }

    public function testRejectsInvalidChangeMetadata(): void
    {
        $importer = new NotificationImporter(new NotificationStore(NotificationDatabase::create(), new NotificationClock()), 1);
        $payload = self::payload(true, false);
        unset($payload['booking_dates']);
        foreach ([
            ['has_date_change' => 'true'],
            ['has_date_change' => false, 'original_dates' => null, 'requested_dates' => null],
            ['original_dates' => null],
            ['requested_dates' => ' '],
            ['requested_guests' => '3 adults'],
            ['action_url' => 'https://www.airbnb.com/reservation/alteration/123'],
            ['priority' => 'normal'],
        ] as $invalid) {
            self::assertSame(422, $importer->import(array_replace($payload, $invalid))[0]);
        }
        unset($payload['requested_guests']);
        self::assertSame(422, $importer->import($payload)[0]);
    }
}

<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Service\{NotificationClock, NotificationImporter, NotificationStore};
use App\Tests\Support\NotificationDatabase;
use PHPUnit\Framework\TestCase;

final class MoneySentNotificationTest extends TestCase
{
    public static function payload(): array
    {
        return ['source' => 'airbnb', 'notification_type' => 'money_sent', 'external_id' => 'CLA-SYNTHETIC01',
            'guest_name' => 'Synthetic Guest', 'unit_name' => 'Synthetic_Unit', 'listing_name' => 'Synthetic listing | Beach',
            'booking_dates' => '9–15 Feb 2027', 'amount' => 4815.5,
            'action_url' => 'https://www.airbnb.com/resolutions/CLA-SYNTHETIC01', 'received_at' => '2026-11-07T00:46:00+00:00'];
    }

    public function testStoresOnlyNotificationMetadataAndPreservesStateOnRetryAndConflict(): void
    {
        $db = NotificationDatabase::create(); $store = new NotificationStore($db, new NotificationClock());
        $importer = new NotificationImporter($store, 1); $payload = self::payload();
        [$status, $created] = $importer->import($payload); self::assertSame(201, $status);
        $saved = $store->inbox(1, 'active', 1, 25)['items'][0];
        self::assertSame('Airbnb — Money Sent', $saved['title']); self::assertSame('normal', $saved['priority']);
        self::assertSame('View details', $saved['action_label']);
        $payload['received_at'] = '2026-11-07T00:46:00Z'; self::assertEquals($payload, $saved['payload']);
        self::assertTrue($store->mark(1, [$created['id']], 'read'));
        self::assertTrue($store->mark(1, [$created['id']], 'archive'));
        $state = $db->fetchAllAssociative('SELECT * FROM notification_user_state');
        [$status, $retry] = $importer->import(array_reverse($payload, true));
        self::assertSame(200, $status); self::assertSame($created['id'], $retry['id']);
        foreach (['amount' => 5000, 'booking_dates' => null, 'listing_name' => 'Changed listing', 'guest_name' => 'Changed guest'] as $key => $value) {
            self::assertSame(409, $importer->import(array_replace($payload, [$key => $value]))[0]);
        }
        self::assertSame($state, $db->fetchAllAssociative('SELECT * FROM notification_user_state'));
        self::assertTrue($store->mark(1, [$created['id']], 'restore'));
        self::assertSame(1, $store->inbox(1, 'active', 1, 25)['total']);
        self::assertSame(['notification', 'notification_user_state', 'user'], $db->createSchemaManager()->listTableNames());
    }

    public function testNullableStayAndWholeNumberAmountsRemainIdempotent(): void
    {
        foreach ([1, 1.0, 4815.5, 0.01] as $amount) {
            $db = NotificationDatabase::create(); $importer = new NotificationImporter(new NotificationStore($db, new NotificationClock()), 1);
            $p = self::payload(); $p['booking_dates'] = null; $p['amount'] = $amount;
            self::assertSame(201, $importer->import($p)[0]);
            self::assertSame(200, $importer->import($p)[0]);
            self::assertNull(json_decode($db->fetchOne('SELECT payload FROM notification'), true)['booking_dates']);
        }
    }

    public function testInvalidInputsNeverWrite(): void
    {
        $db = NotificationDatabase::create(); $importer = new NotificationImporter(new NotificationStore($db, new NotificationClock()), 1);
        foreach ([['amount' => -1], ['amount' => 0], ['amount' => '4815.50'], ['amount' => true], ['amount' => 1.001], ['amount' => 0.000001], ['amount' => 1.00000001], ['amount' => 1e20], ['amount' => INF], ['amount' => NAN],
            ['external_id' => '123'], ['external_id' => '../CLA-X'], ['action_url' => 'https://www.airbnb.com/resolutions/CLA-OTHER'],
            ['action_url' => 'http://www.airbnb.com/resolutions/CLA-SYNTHETIC01'], ['action_url' => 'https://evil.test/resolutions/CLA-SYNTHETIC01'],
            ['action_url' => 'https://www.airbnb.com/resolutions/CLA-SYNTHETIC01?x=1'], ['booking_dates' => ''], ['listing_name' => null],
            ['priority' => 'critical'], ['currency' => 'MXN'], ['resolution' => 'done']] as $change) {
            self::assertSame(422, $importer->import(array_replace(self::payload(), $change))[0]);
        }
        foreach (array_keys(self::payload()) as $field) {
            $p = self::payload(); unset($p[$field]); self::assertSame(422, $importer->import($p)[0], $field);
        }
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM notification'));
    }
}

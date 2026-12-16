<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Service\{NotificationClock, NotificationImporter, NotificationStore};
use App\Tests\Support\NotificationDatabase;
use PHPUnit\Framework\TestCase;

final class PublishedReviewNotificationTest extends TestCase
{
    public static function payload(string $id = '9900000000000000701'): array
    {
        return ['source' => 'airbnb', 'notification_type' => 'review_published', 'external_id' => $id,
            'rating' => 4, 'unit_id' => 999999, 'unit_name' => 'Synthetic_Review_Unit', 'guest_name' => 'Synthetic Review Guest',
            'action_url' => 'https://www.airbnb.com/progress/reviews/details/'.$id,
            'review_date' => '2026-11-29', 'check_in' => '2026-11-11', 'check_out' => '2026-11-15',
            'received_at' => '2026-11-29T06:38:35+00:00'];
    }

    public function testEveryRatingCreatesAnInformationalNotificationAndRetainsAllMetadata(): void
    {
        $db = NotificationDatabase::create(); $store = new NotificationStore($db, new NotificationClock());
        $importer = new NotificationImporter($store, 1);
        $tables = $db->createSchemaManager()->listTableNames();
        foreach (range(1, 5) as $rating) {
            $payload = self::payload('990000000000000070'.$rating); $payload['rating'] = $rating;
            [$status, $result] = $importer->import($payload);
            self::assertSame(201, $status);
            $saved = $db->fetchAssociative('SELECT * FROM notification WHERE id = ?', [$result['id']]);
            self::assertSame($rating <= 3 ? 'high' : 'normal', $saved['priority']);
            self::assertSame('New Airbnb Review', $saved['title']);
            self::assertSame('View review', $saved['action_label']);
            self::assertSame('Synthetic Review Guest left a '.$rating.'-star review.', $saved['message']);
            $payload['received_at'] = '2026-11-29T06:38:35Z';
            self::assertEquals($payload, json_decode($saved['payload'], true));
        }
        self::assertSame(3, $store->inbox(1, 'active', 1, 1)['high_count']);
        self::assertSame(5, $store->inbox(1, 'active', 1, 25)['unread_count']);
        self::assertSame($tables, $db->createSchemaManager()->listTableNames(), 'No review/business tables are introduced or required.');
        $payload = self::payload('9900000000000000708'); $payload['unit_id'] = null;
        self::assertSame(201, $importer->import($payload)[0]);
    }

    public function testArchivedLegacyLowReviewDisplaysHighPriority(): void
    {
        $db = NotificationDatabase::create();
        $store = new NotificationStore($db, new NotificationClock());
        $payload = array_replace(self::payload(), ['rating' => 3]);
        [, $result] = (new NotificationImporter($store, 1))->import($payload);
        $db->update('notification', ['priority' => 'normal'], ['id' => $result['id']]);
        $store->mark(1, [$result['id']], 'read');
        self::assertSame(1, $store->inbox(1, 'active', 1, 25)['high_count']);
        self::assertSame(0, $store->inbox(2, 'active', 1, 25)['high_count']);
        $store->mark(1, [$result['id']], 'archive');
        self::assertSame(0, $store->inbox(1, 'active', 1, 25)['high_count']);
        self::assertSame('high', $store->inbox(1, 'archived', 1, 25)['items'][0]['priority']);
    }

    public function testRetriesPreserveStateAndDifferentNotificationTypesCanShareExternalId(): void
    {
        $db = NotificationDatabase::create(); $store = new NotificationStore($db, new NotificationClock());
        $importer = new NotificationImporter($store, 1); $payload = self::payload();
        [$status, $result] = $importer->import($payload); self::assertSame(201, $status);
        $store->mark(1, [$result['id']], 'read'); $store->mark(1, [$result['id']], 'archive');
        $state = $db->fetchAllAssociative('SELECT * FROM notification_user_state');
        $retry = array_reverse($payload, true); $retry['received_at'] = '2026-11-29T01:38:35-05:00';
        [$status, $duplicate] = $importer->import($retry);
        self::assertSame(200, $status); self::assertSame($result['id'], $duplicate['id']);
        foreach (['rating' => 3, 'unit_id' => null, 'review_date' => '2026-11-30', 'check_in' => '2026-11-10'] as $field => $value) {
            self::assertSame(409, $importer->import(array_replace($payload, [$field => $value]))[0]);
        }
        self::assertSame($state, $db->fetchAllAssociative('SELECT * FROM notification_user_state'));
        self::assertSame(201, $importer->import(NotificationDatabase::payload($payload['external_id']))[0]);
        self::assertSame(2, (int) $db->fetchOne('SELECT COUNT(*) FROM notification'));
    }

    public function testUnknownOrPartialStayDatesAreStoredAndRetriesRemainIdempotent(): void
    {
        $db = NotificationDatabase::create(); $store = new NotificationStore($db, new NotificationClock());
        $importer = new NotificationImporter($store, 1);
        foreach ([[null, null], ['2026-11-11', null], [null, '2026-11-15']] as $case => [$checkIn, $checkOut]) {
            foreach (range(1, 5) as $rating) {
                $payload = self::payload('990000000000008'.$case.$rating);
                $payload['check_in'] = $checkIn; $payload['check_out'] = $checkOut;
                $payload['unit_id'] = null; $payload['rating'] = $rating;
                [$status, $created] = $importer->import($payload); self::assertSame(201, $status);
                $saved = json_decode($db->fetchOne('SELECT payload FROM notification WHERE id = ?', [$created['id']]), true);
                self::assertSame($checkIn, $saved['check_in']); self::assertSame($checkOut, $saved['check_out']);
                self::assertNull($saved['unit_id']);
                $payload['received_at'] = '2026-11-29T06:38:35Z'; self::assertEquals($payload, $saved);
                [$status, $duplicate] = $importer->import($payload);
                self::assertSame(200, $status); self::assertSame($created['id'], $duplicate['id']);
            }
        }
        self::assertSame(15, $store->inbox(1, 'active', 1, 25)['unread_count']);
    }

    public function testInvalidPublishedMetadataIsRejectedWithoutWrites(): void
    {
        $db = NotificationDatabase::create(); $importer = new NotificationImporter(new NotificationStore($db, new NotificationClock()), 1);
        foreach ([['rating' => 0], ['rating' => 6], ['rating' => '4'], ['rating' => 4.0], ['unit_id' => 0], ['unit_id' => '51'],
            ['review_date' => '2026-02-30'], ['review_date' => null], ['check_in' => ''], ['check_out' => 'unknown'], ['check_in' => '2026-02-30'], ['check_in' => '2026-11-15'], ['check_out' => '2026-11-10'],
            ['action_url' => 'https://www.airbnb.com/progress/reviews/details/999'],
            ['action_url' => 'https://www.airbnb.com.evil.test/progress/reviews/details/9900000000000000701'],
            ['action_url' => 'https://www.airbnb.com/progress/reviews/details/9900000000000000701?redirect=elsewhere'],
            ['resolution' => 'done'], ['priority' => 'critical'], ['booking_dates' => 'unsupported']] as $change) {
            self::assertSame(422, $importer->import(array_replace(self::payload(), $change))[0], json_encode($change));
        }
        foreach (array_keys(self::payload()) as $field) {
            $payload = self::payload(); unset($payload[$field]);
            self::assertSame(422, $importer->import($payload)[0], 'Missing '.$field);
        }
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM notification'));
    }
}

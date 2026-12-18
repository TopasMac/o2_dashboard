<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Service\{PublishedReviewRatings, NotificationClock, NotificationImporter, NotificationStore};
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
        $db = NotificationDatabase::withRatings(); $store = new NotificationStore($db, new NotificationClock());
        $importer = new NotificationImporter($store, 1);
        $db->insert('unit', ['id' => 51, 'unit_name' => 'Synthetic_Review_Unit']);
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
        self::assertSame(5, (int) $db->fetchOne('SELECT COUNT(*) FROM reviews_airbnb_rating WHERE unit_id = 51'));
        $ratingRow = $db->fetchAssociative('SELECT * FROM reviews_airbnb_rating WHERE airbnb_review_id = ?', [$payload['external_id']]);
        self::assertSame($payload['action_url'], $ratingRow['url']);
        self::assertSame($payload['review_date'], $ratingRow['date']);
        self::assertSame($payload['guest_name'], $ratingRow['guest_name']);
        self::assertSame(5, (int) $ratingRow['rating']);
        $payload = self::payload('9900000000000000708'); $payload['unit_id'] = null;
        self::assertSame(201, $importer->import($payload)[0]);
    }

    public function testArchivedLegacyLowReviewDisplaysHighPriority(): void
    {
        $db = NotificationDatabase::withRatings();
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
        $db = NotificationDatabase::withRatings(); $store = new NotificationStore($db, new NotificationClock());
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
        self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM reviews_airbnb_rating'));
        self::assertNull($db->fetchOne('SELECT unit_id FROM reviews_airbnb_rating'));
    }

    public function testUnknownOrPartialStayDatesAreStoredAndRetriesRemainIdempotent(): void
    {
        $db = NotificationDatabase::withRatings(); $store = new NotificationStore($db, new NotificationClock());
        $importer = new NotificationImporter($store, 1);
        foreach ([[null, null], ['2026-11-11', null], [null, '2026-11-15']] as $case => [$checkIn, $checkOut]) {
            foreach (range(1, 5) as $rating) {
                $payload = self::payload('990000000000008'.$case.$rating);
                $payload['check_in'] = $checkIn; $payload['check_out'] = $checkOut;
                $payload['unit_id'] = null; $payload['rating'] = $rating;
                [$status, $created] = $importer->import($payload); self::assertSame(201, $status);
                $saved = json_decode($db->fetchOne('SELECT payload FROM notification WHERE id = ?', [$created['id']]), true);
                $dates = $db->fetchNumeric('SELECT check_in, check_out FROM reviews_airbnb_rating WHERE airbnb_review_id = ?', [$payload['external_id']]);
                self::assertSame([$checkIn, $checkOut], $dates);
                self::assertSame($checkIn, $saved['check_in']); self::assertSame($checkOut, $saved['check_out']);
                self::assertNull($saved['unit_id']);
                $payload['received_at'] = '2026-11-29T06:38:35Z'; self::assertEquals($payload, $saved);
                [$status, $duplicate] = $importer->import($payload);
                self::assertSame(200, $status); self::assertSame($created['id'], $duplicate['id']);
            }
        }
        self::assertSame(15, $store->inbox(1, 'active', 1, 25)['unread_count']);
    }

    public function testBackfillIsInsertOnlyAndReplaysPreserveInbox(): void
    {
        $db = NotificationDatabase::withRatings();
        $store = new NotificationStore($db, new NotificationClock());
        $importer = new NotificationImporter($store, 1);
        $payload = self::payload();
        [, $result] = $importer->import($payload);
        $store->mark(1, [$result['id']], 'archive');
        $importer->import(NotificationDatabase::payload());
        $state = $db->fetchAllAssociative('SELECT * FROM notification_user_state');
        $db->delete('reviews_airbnb_rating', ['airbnb_review_id' => $payload['external_id']]);
        $ratings = new PublishedReviewRatings($db);
        self::assertSame(1, $ratings->backfill(false)['missing']);
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM reviews_airbnb_rating'));
        self::assertSame(1, $ratings->backfill(true)['inserted']);
        self::assertSame(1, $ratings->backfill(true)['existing']);
        self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM reviews_airbnb_rating'));
        self::assertSame(2, (int) $db->fetchOne('SELECT COUNT(*) FROM notification'));
        self::assertSame($state, $db->fetchAllAssociative('SELECT * FROM notification_user_state'));
        $db->update('reviews_airbnb_rating', ['rating' => 2], ['airbnb_review_id' => $payload['external_id']]);
        self::assertSame(1, $ratings->backfill(false)['conflicts']);
        self::assertSame(2, (int) $db->fetchOne('SELECT rating FROM reviews_airbnb_rating'));
    }

    public function testIdenticalRetryRepairsMissingRatingButConflictingRetryDoesNot(): void
    {
        $db = NotificationDatabase::withRatings();
        $store = new NotificationStore($db, new NotificationClock());
        $importer = new NotificationImporter($store, 1);
        $payload = self::payload();
        [, $result] = $importer->import($payload);
        $store->mark(1, [$result['id']], 'archive');
        $state = $db->fetchAllAssociative('SELECT * FROM notification_user_state');
        $db->delete('reviews_airbnb_rating', ['airbnb_review_id' => $payload['external_id']]);
        self::assertSame(409, $importer->import(array_replace($payload, ['rating' => 1]))[0]);
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM reviews_airbnb_rating'));
        self::assertSame(200, $importer->import($payload)[0]);
        self::assertSame(4, (int) $db->fetchOne('SELECT rating FROM reviews_airbnb_rating'));
        self::assertSame($state, $db->fetchAllAssociative('SELECT * FROM notification_user_state'));
    }

    public function testExistingRatingWinsAndConflictsStopTheWholeBackfill(): void
    {
        $db = NotificationDatabase::withRatings();
        $ratings = new PublishedReviewRatings($db);
        $importer = new NotificationImporter(new NotificationStore($db, new NotificationClock()), 1);
        $first = self::payload('1001');
        $second = self::payload('1002');
        $importer->import($first);
        $db->delete('reviews_airbnb_rating', ['airbnb_review_id' => '1001']);
        $ratings->record(array_replace($second, ['rating' => 1]));
        [$status, $body] = $importer->import($second);
        self::assertSame(201, $status);
        self::assertTrue($body['rating_conflict']);
        try {
            $ratings->backfill(true);
            self::fail('A conflict must prevent a partial backfill.');
        } catch (\RuntimeException $e) {
            self::assertStringContainsString('rolled back', $e->getMessage());
        }
        self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM reviews_airbnb_rating'));
        self::assertSame(1, (int) $db->fetchOne('SELECT rating FROM reviews_airbnb_rating'));
    }

    public function testFailedRatingWriteRollsBackBothNotificationRows(): void
    {
        $db = NotificationDatabase::withRatings();
        $db->executeStatement("CREATE TRIGGER fail_rating BEFORE INSERT ON reviews_airbnb_rating BEGIN SELECT RAISE(ABORT, 'rating failed'); END");
        try {
            (new NotificationImporter(new NotificationStore($db, new NotificationClock()), 1))->import(self::payload());
            self::fail('Expected failed insert');
        } catch (\Doctrine\DBAL\Exception $e) {
            self::assertStringContainsString('rating failed', $e->getMessage());
        }
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM notification'));
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM notification_user_state'));
    }

    public function testMissingGuestIsOptionalOnlyForPublishedRatings(): void
    {
        $db = NotificationDatabase::withRatings();
        $importer = new NotificationImporter(new NotificationStore($db, new NotificationClock()), 1);
        $payload = self::payload();
        $payload['rating'] = 2;
        unset($payload['guest_name']);
        self::assertSame(201, $importer->import($payload)[0]);
        foreach ([null, '', '   '] as $guest) {
            self::assertSame(200, $importer->import($payload + ['guest_name' => $guest])[0]);
        }
        self::assertSame('A guest left a 2-star review.', $db->fetchOne('SELECT message FROM notification'));
        self::assertSame('high', $db->fetchOne('SELECT priority FROM notification'));
        self::assertNull($db->fetchOne('SELECT guest_name FROM reviews_airbnb_rating'));
        self::assertSame(1, (new PublishedReviewRatings($db))->backfill(false)['existing']);
        self::assertSame(422, $importer->import($payload + ['guest_name' => []])[0]);
        self::assertSame(422, $importer->import(array_replace(NotificationDatabase::payload(), ['guest_name' => null]))[0]);
    }

    public function testConfirmedAmiraSpellingResolvesWithoutAnIdAndKeepsSubmittedName(): void
    {
        $db = NotificationDatabase::withRatings();
        $db->insert('unit', ['id' => 777, 'unit_name' => 'Amira_A211C']);
        $importer = new NotificationImporter(new NotificationStore($db, new NotificationClock()), 1);
        $payload = array_replace(self::payload(), ['unit_name' => 'Amira_C211A']);
        unset($payload['unit_id']);
        self::assertSame(201, $importer->import($payload)[0]);
        self::assertSame(200, $importer->import($payload + ['unit_id' => null])[0]);
        self::assertSame([777, 'Amira_C211A'], $db->fetchNumeric('SELECT unit_id, unit_name FROM reviews_airbnb_rating'));
    }

    public function testInvalidPublishedMetadataIsRejectedWithoutWrites(): void
    {
        $db = NotificationDatabase::withRatings(); $importer = new NotificationImporter(new NotificationStore($db, new NotificationClock()), 1);
        foreach ([['rating' => 0], ['rating' => 6], ['rating' => '4'], ['rating' => 4.0], ['unit_id' => 0], ['unit_id' => '51'],
            ['review_date' => '2026-02-30'], ['review_date' => null], ['check_in' => ''], ['check_out' => 'unknown'], ['check_in' => '2026-02-30'], ['check_in' => '2026-11-15'], ['check_out' => '2026-11-10'],
            ['action_url' => 'https://www.airbnb.com/progress/reviews/details/999'],
            ['action_url' => 'https://www.airbnb.com.evil.test/progress/reviews/details/9900000000000000701'],
            ['action_url' => 'https://www.airbnb.com/progress/reviews/details/9900000000000000701?redirect=elsewhere'],
            ['resolution' => 'done'], ['priority' => 'critical'], ['booking_dates' => 'unsupported']] as $change) {
            self::assertSame(422, $importer->import(array_replace(self::payload(), $change))[0], json_encode($change));
        }
        foreach (array_diff(array_keys(self::payload()), ['guest_name', 'unit_id']) as $field) {
            $payload = self::payload(); unset($payload[$field]);
            self::assertSame(422, $importer->import($payload)[0], 'Missing '.$field);
        }
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM notification'));
    }
}

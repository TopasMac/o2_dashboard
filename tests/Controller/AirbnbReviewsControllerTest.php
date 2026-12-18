<?php

declare(strict_types=1);

namespace App\Tests\Controller;

use App\Controller\Api\AirbnbReviewsController;
use App\Service\{NotificationClock, NotificationImporter, NotificationStore, PublishedReviewRatings};
use App\Tests\Service\PublishedReviewNotificationTest;
use App\Tests\Support\NotificationDatabase;
use PHPUnit\Framework\TestCase;

final class AirbnbReviewsControllerTest extends TestCase
{
    public function testReportRequiresPermanentRatingsAndUsesPublicationOrderAndCurrentUnitNames(): void
    {
        $db = NotificationDatabase::withRatings();
        $store = new NotificationStore($db, new NotificationClock());
        $importer = new NotificationImporter($store, 1);
        $first = PublishedReviewNotificationTest::payload('10001');
        $db->insert('unit', ['id' => 22, 'unit_name' => $first['unit_name']]);
        $importer->import($first);
        $db->update('unit', ['unit_name' => 'Renamed'], ['id' => 22]);
        $second = PublishedReviewNotificationTest::payload('10002');
        $second['review_date'] = '2026-12-04';
        $second['guest_name'] = null;
        $second['unit_name'] = 'Unmatched';
        [, $created] = $importer->import($second);
        $store->mark(1, [$created['id']], 'archive');
        $db->delete('reviews_airbnb_rating', ['airbnb_review_id' => '10002']);
        $importer->import(NotificationDatabase::payload('10003'));
        $controller = new AirbnbReviewsController();
        $before = json_decode($controller->index($db)->getContent(), true)['items'];
        self::assertSame(['10001'], array_column($before, 'id'));

        self::assertSame(1, (new PublishedReviewRatings($db))->backfill(true)['inserted']);
        $response = $controller->index($db);
        $rows = json_decode($response->getContent(), true)['items'];
        self::assertSame(['10002', '10001'], array_column($rows, 'id'));
        self::assertSame(['Unmatched', 'Renamed'], array_column($rows, 'unit'));
        self::assertNull($rows[0]['guest']);
        self::assertSame('2026-11-15', $rows[0]['checkout']);
        self::assertSame('2026-12-04', $rows[0]['published']);
        self::assertTrue($response->headers->hasCacheControlDirective('no-store'));
    }
}

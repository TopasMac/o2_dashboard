<?php

namespace App\Tests\Service;

use App\Service\AlertStateStore;
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\TestCase;

final class AlertStateStoreTest extends TestCase
{
    public function testReadDismissAndRetriesRemainIndependentAndUserScoped(): void
    {
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $db->executeStatement('CREATE TABLE alert_user_state (user_id INT NOT NULL, occurrence_key VARCHAR(191) NOT NULL, read_at DATETIME DEFAULT NULL, dismissed_at DATETIME DEFAULT NULL, PRIMARY KEY(user_id, occurrence_key))');
        $store = new AlertStateStore($db);
        $key = 'service-payment:missing:internet:42:2026-11';
        $next = 'service-payment:missing:internet:42:2026-12';

        $store->mark(1, [$key], 'read');
        self::assertNotNull($store->forUser(1)[$key]['readAt']);
        self::assertNull($store->forUser(1)[$key]['dismissedAt']);
        self::assertSame([], $store->forUser(2));
        $readAt = $store->forUser(1)[$key]['readAt'];

        $store->mark(1, [$key, $key], 'dismiss');
        $dismissedAt = $store->forUser(1)[$key]['dismissedAt'];
        $store->mark(1, [$key], 'read');
        $store->mark(1, [$key], 'dismiss');
        self::assertSame($readAt, $store->forUser(1)[$key]['readAt']);
        self::assertSame($dismissedAt, $store->forUser(1)[$key]['dismissedAt']);
        self::assertArrayNotHasKey($next, $store->forUser(1));
        self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM alert_user_state'));
    }
}

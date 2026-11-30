<?php

namespace App\Tests\Service;

use App\Service\AlertStateStore;
use Doctrine\DBAL\DriverManager;
use Doctrine\DBAL\Schema\Schema;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

final class AlertStateMigrationTest extends TestCase
{
    public function testNewMigrationOnEmptyDisposableMysql(): void
    {
        $port = getenv('ALERT_STATE_DISPOSABLE_MYSQL_PORT');
        if (!$port) self::markTestSkipped('Requires a separately created empty disposable MySQL container; never the shared snapshot.');
        self::assertNotSame('3308', $port, 'Do not run against the shared development database.');
        $db = DriverManager::getConnection(['driver' => 'pdo_mysql', 'host' => '127.0.0.1', 'port' => (int) $port, 'dbname' => 'owners2_dev', 'user' => 'root', 'password' => '']);
        self::assertSame('owners2_dev', $db->getDatabase());
        self::assertSame([], $db->createSchemaManager()->listTableNames(), 'Target must be an empty disposable database.');
        $db->executeStatement('CREATE TABLE user (id INT NOT NULL PRIMARY KEY) ENGINE=InnoDB');
        $db->insert('user', ['id' => 1]);
        require_once dirname(__DIR__, 2).'/migrations/Version20261130000000.php';
        $migration = new \DoctrineMigrations\Version20261130000000($db, new NullLogger());
        $migration->up(new Schema());
        self::assertCount(1, $migration->getSql());
        foreach ($migration->getSql() as $query) $db->executeStatement($query->getStatement());
        $table = $db->createSchemaManager()->introspectTable('alert_user_state');
        self::assertSame(['user_id', 'occurrence_key'], $table->getPrimaryKey()->getColumns());
        self::assertCount(1, $table->getForeignKeys());
        $store = new AlertStateStore($db);
        $key = 'service-payment:missing:internet:42:2026-11';
        $store->mark(1, [$key], 'read');
        $store->mark(1, [$key], 'dismiss');
        $store->mark(1, [$key], 'dismiss');
        self::assertNotNull($store->forUser(1)[$key]['readAt']);
        self::assertNotNull($store->forUser(1)[$key]['dismissedAt']);
        self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM alert_user_state'));
        // Delete only our synthetic fixture to verify FK cleanup in the disposable target.
        $db->delete('user', ['id' => 1]);
        self::assertSame([], $store->forUser(1));
    }
}

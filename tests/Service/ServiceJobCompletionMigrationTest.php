<?php

namespace App\Tests\Service;

use Doctrine\DBAL\DriverManager;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\DBAL\Exception\ForeignKeyConstraintViolationException;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

final class ServiceJobCompletionMigrationTest extends TestCase
{
    public function testAdditiveMigrationPreservesHistoricalDoneJobsAndInstructions(): void
    {
        $port = getenv('SERVICE_COMPLETION_DISPOSABLE_MYSQL_PORT');
        if (!$port) self::markTestSkipped('Requires an empty disposable MySQL container.');
        self::assertNotContains((string) $port, ['3306', '3307', '3308']);
        $db = DriverManager::getConnection(['driver' => 'pdo_mysql', 'host' => '127.0.0.1', 'port' => (int) $port, 'dbname' => 'owners2_dev', 'user' => 'root', 'password' => '']);
        self::assertSame([], $db->createSchemaManager()->listTableNames());
        $db->executeStatement('CREATE TABLE user (id INT PRIMARY KEY) ENGINE=InnoDB');
        $db->executeStatement('CREATE TABLE service_job (id INT PRIMARY KEY, status VARCHAR(16), notes LONGTEXT) ENGINE=InnoDB');
        $db->insert('service_job', ['id' => 1, 'status' => 'done', 'notes' => 'Existing instructions']);
        $db->insert('service_job', ['id' => 2, 'status' => 'pending', 'notes' => 'Pending instructions']);
        require_once dirname(__DIR__, 2).'/migrations/Version20261202000100.php';
        $migration = new \DoctrineMigrations\Version20261202000100($db, new NullLogger());
        $migration->up(new Schema());
        foreach ($migration->getSql() as $query) $db->executeStatement($query->getStatement());
        self::assertSame(['id' => 1, 'status' => 'done', 'notes' => 'Existing instructions', 'done_by_user_id' => null, 'done_at' => null, 'worker_notes' => null], $db->fetchAssociative('SELECT * FROM service_job WHERE id=1'));
        $db->insert('user', ['id' => 4]);
        $db->update('service_job', ['status' => 'done', 'done_by_user_id' => 4, 'done_at' => '2026-12-04 19:35:00', 'worker_notes' => 'Delivered'], ['id' => 2]);
        self::assertSame('Pending instructions', $db->fetchOne('SELECT notes FROM service_job WHERE id=2'));
        self::assertSame('2026-12-04 19:35:00', $db->fetchOne('SELECT done_at FROM service_job WHERE id=2'));
        try {
            $db->update('service_job', ['done_by_user_id' => 999], ['id' => 2]);
            self::fail('Completion actors must exist.');
        } catch (ForeignKeyConstraintViolationException) { self::assertTrue(true); }
        try {
            // Only synthetic data in this task's disposable container.
            $db->delete('user', ['id' => 4]);
            self::fail('Completion attribution must survive account deletion attempts.');
        } catch (ForeignKeyConstraintViolationException) { self::assertTrue(true); }
    }
}

<?php

namespace App\Tests\Service;

use Doctrine\DBAL\DriverManager;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\DBAL\Exception\ForeignKeyConstraintViolationException;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

final class CleaningCompletionMigrationTest extends TestCase
{
    public function testAdditiveMigrationPreservesHistoricalCleaningsAndEmployeeTime(): void
    {
        $port = getenv('CLEANING_COMPLETION_DISPOSABLE_MYSQL_PORT');
        if (!$port) self::markTestSkipped('Requires an empty disposable MySQL container.');
        self::assertNotContains((string) $port, ['3306', '3307', '3308']);
        $db = DriverManager::getConnection(['driver' => 'pdo_mysql', 'host' => '127.0.0.1', 'port' => (int) $port, 'dbname' => 'owners2_dev', 'user' => 'root', 'password' => '']);
        self::assertSame([], $db->createSchemaManager()->listTableNames());
        $db->executeStatement('CREATE TABLE user (id INT PRIMARY KEY) ENGINE=InnoDB');
        $db->executeStatement('CREATE TABLE hk_cleanings (id INT PRIMARY KEY, status VARCHAR(16), notes LONGTEXT, done_at DATETIME DEFAULT NULL, done_by_employee_id INT DEFAULT NULL) ENGINE=InnoDB');
        $db->insert('hk_cleanings', ['id' => 1, 'status' => 'done', 'notes' => 'Existing instructions', 'done_at' => '2026-11-01 10:00:00', 'done_by_employee_id' => 8]);
        $db->insert('hk_cleanings', ['id' => 2, 'status' => 'pending', 'notes' => 'Pending instructions']);
        require_once dirname(__DIR__, 2).'/migrations/Version20261203000100.php';
        $migration = new \DoctrineMigrations\Version20261203000100($db, new NullLogger());
        $migration->up(new Schema());
        foreach ($migration->getSql() as $query) $db->executeStatement($query->getStatement());
        self::assertSame(['id' => 1, 'status' => 'done', 'notes' => 'Existing instructions', 'done_at' => '2026-11-01 10:00:00', 'done_by_employee_id' => 8, 'done_by_user_id' => null, 'completion_recorded_at' => null], $db->fetchAssociative('SELECT * FROM hk_cleanings WHERE id=1'));
        $db->insert('user', ['id' => 4]);
        $db->update('hk_cleanings', ['status' => 'done', 'done_by_user_id' => 4, 'completion_recorded_at' => '2026-12-04 19:35:00'], ['id' => 2]);
        self::assertSame('Pending instructions', $db->fetchOne('SELECT notes FROM hk_cleanings WHERE id=2'));
        self::assertSame('2026-12-04 19:35:00', $db->fetchOne('SELECT completion_recorded_at FROM hk_cleanings WHERE id=2'));
        try {
            $db->update('hk_cleanings', ['done_by_user_id' => 999], ['id' => 2]);
            self::fail('Completion actors must exist.');
        } catch (ForeignKeyConstraintViolationException) { self::assertTrue(true); }
        try {
            // Only synthetic data in this task's disposable container.
            $db->delete('user', ['id' => 4]);
            self::fail('Completion attribution must survive account deletion attempts.');
        } catch (ForeignKeyConstraintViolationException) { self::assertTrue(true); }
    }
}

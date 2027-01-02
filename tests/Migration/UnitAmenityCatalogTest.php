<?php

declare(strict_types=1);

namespace App\Tests\Migration;

use App\Service\UnitAmenityRule;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\DriverManager;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\Exception\AbortMigration;
use Doctrine\Migrations\Exception\IrreversibleMigration;
use DoctrineMigrations\Version20270101000300;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

final class UnitAmenityCatalogTest extends TestCase
{
    private Connection $db;

    protected function setUp(): void
    {
        require_once dirname(__DIR__, 2).'/migrations/Version20270101000300.php';
        $this->db = DriverManager::getConnection(['driver'=>'pdo_sqlite', 'memory'=>true]);
        $this->db->executeStatement('PRAGMA foreign_keys = ON');
        $this->db->executeStatement('CREATE TABLE unit_amenity_group (
            id INTEGER PRIMARY KEY, en TEXT UNIQUE, es TEXT UNIQUE, active INTEGER, revision INTEGER, settings TEXT)');
        $this->db->executeStatement('CREATE TABLE unit_amenity_catalog (
            id INTEGER PRIMARY KEY, kind TEXT, en TEXT, es TEXT, category_id INTEGER REFERENCES unit_amenity_catalog,
            active INTEGER, revision INTEGER, settings TEXT, group_id INTEGER REFERENCES unit_amenity_group,
            UNIQUE(kind,en), UNIQUE(kind,es))');
    }

    private function plan(): array
    {
        $migration = new Version20270101000300($this->db, new NullLogger());
        $migration->up(new Schema());
        return $migration->getSql();
    }

    public function testSnapshotAndExactReplay(): void
    {
        $queries = $this->plan();
        self::assertCount(201, $queries);
        foreach ($queries as $query) {
            $this->db->executeStatement($query->getStatement(), $query->getParameters(), $query->getTypes());
        }
        self::assertSame([], $this->plan());
        self::assertSame(2, $this->db->fetchOne('SELECT COUNT(*) FROM unit_amenity_group'));
        self::assertSame(30, $this->db->fetchOne("SELECT COUNT(*) FROM unit_amenity_catalog WHERE kind='category'"));
        self::assertSame(168, $this->db->fetchOne("SELECT COUNT(*) FROM unit_amenity_catalog WHERE kind='item' AND active=1"));
        self::assertSame('Clothespins', $this->db->fetchOne('SELECT en FROM unit_amenity_catalog WHERE active=0'));
        self::assertSame(4, $this->db->fetchOne('SELECT COUNT(*) FROM unit_amenity_catalog WHERE group_id IS NOT NULL'));
        foreach ($this->db->fetchFirstColumn("SELECT settings FROM unit_amenity_catalog WHERE kind='item'
            UNION ALL SELECT settings FROM unit_amenity_group") as $settings) {
            $rule = json_decode($settings, true, 512, JSON_THROW_ON_ERROR);
            self::assertEquals($rule, UnitAmenityRule::validate($rule));
        }

        $this->db->executeStatement("UPDATE unit_amenity_catalog SET en='Edited' WHERE id=103");
        $this->expectException(AbortMigration::class);
        $this->plan();
    }

    public function testPartialCatalogBlocksImport(): void
    {
        $this->db->executeStatement("INSERT INTO unit_amenity_group (id, en) VALUES (9, 'Existing')");
        $this->expectException(AbortMigration::class);
        $this->plan();
    }

    public function testRollbackPreservesCatalog(): void
    {
        $this->expectException(IrreversibleMigration::class);
        (new Version20270101000300($this->db, new NullLogger()))->down(new Schema());
    }
}

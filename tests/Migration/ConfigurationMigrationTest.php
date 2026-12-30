<?php

namespace App\Tests\Migration;

use App\Service\PropertyConfiguration\ConfigurationStore;
use App\Service\PropertyConfiguration\LayoutSuggestions;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\Exception\AbortMigration;
use DoctrineMigrations\Version20261227000400;
use PHPUnit\Framework\TestCase;
use DoctrineMigrations\Version20261229000100;
use Psr\Log\NullLogger;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final class ConfigurationMigrationTest extends TestCase
{
    public function testSuggestionsNeverGuessRoomOrAmenity(): void
    {
        $row = ['type'=>'2 Bdr','baths'=>0,'pax'=>4,'beds'=>2,'bed_config'=>'[{"type":"king","count":2}]'];
        $plan = LayoutSuggestions::plan($row);
        self::assertSame([], $plan['beds']);
        self::assertSame(0, $plan['layout']['bathroom']);
        self::assertNull($plan['layout']['living']);
        self::assertNull($plan['layout']['parking']);
        self::assertNotEmpty($plan['review']);
        $row['type'] = 'Studio';
        self::assertSame(['studio:1'=>['king'=>2]], LayoutSuggestions::plan($row)['beds']);
        $row['beds'] = 1;
        self::assertSame([], LayoutSuggestions::plan($row)['beds']);
        $row['type'] = 'Alor';
        self::assertNull(LayoutSuggestions::plan($row));
    }

    // Called only by the isolated MySQL rehearsal. Never bootstrap the application database.
    public static function exercise(Connection $db): void
    {
        if (($db->getParams()['host'] ?? '') !== '127.0.0.1' || $db->fetchOne('SELECT DATABASE()') !== 'unit_fixture'
            || $db->fetchAllAssociative('SHOW TABLES') || $db->getParams()['user'] !== 'fixture') {
            throw new \LogicException('Expected an empty disposable database.');
        }
        require_once dirname(__DIR__, 2).'/migrations/Version20261227000400.php';
        require_once dirname(__DIR__, 2).'/migrations/Version20261229000100.php';
        $run = static function (string $direction, string $version = Version20261227000400::class) use ($db): void {
            $migration = new $version($db, new NullLogger());
            $migration->$direction(new Schema());
            foreach ($migration->getSql() as $sql) {
                $db->executeStatement($sql->getStatement(), $sql->getParameters(), $sql->getTypes());
            }
        };
        $db->executeStatement('CREATE TABLE condo (id INT PRIMARY KEY)');
        $db->executeStatement('CREATE TABLE unit (id INT PRIMARY KEY, status VARCHAR(20), date_ended DATE, type VARCHAR(20), baths INT, pax INT, beds INT, bed_config JSON)');
        $db->executeStatement('INSERT INTO condo VALUES (1)');
        $db->executeStatement("INSERT INTO unit VALUES (1,'Active',NULL,'1 Bdr',1,2,1,'[{\"type\":\"king\",\"count\":1}]'),
            (2,'Inactive',NULL,'Studio',0,1,0,NULL),(3,'Active',NULL,'Other',1,2,0,NULL),(4,'Active','2020-01-01','Studio',1,2,0,NULL)");
        $legacy = $db->fetchAllAssociative('SELECT * FROM unit ORDER BY id');
        $run('up');
        $run('down');
        self::assertCount(2, $db->fetchFirstColumn('SHOW TABLES'));
        $run('up');
        foreach (['up', 'down', 'up'] as $direction) {
            $run($direction, Version20261229000100::class);
        }
        require_once dirname(__DIR__, 2).'/migrations/Version20261229000200.php';
        foreach (['up', 'down', 'up'] as $direction) {
            $run($direction, \DoctrineMigrations\Version20261229000200::class);
        }
        require_once dirname(__DIR__, 2).'/migrations/Version20261229000300.php';
        foreach (['up', 'down', 'up'] as $direction) {
            $run($direction, \DoctrineMigrations\Version20261229000300::class);
        }
        $store = new ConfigurationStore($db);
        $seed = new LayoutSuggestions($db, $store);
        self::assertSame([1], $seed->run()['eligible']);
        self::assertNull($store->unit(1));
        $db->setNestTransactionsWithSavepoints(true);
        $db->beginTransaction();
        try {
            self::assertSame([1], $seed->run(true)['eligible']);
            self::assertSame([], $seed->run(true)['eligible']);
            $unit = $store->unit(1);
            self::assertSame('suggested', $unit['state']);
            self::assertSame(['bedroom:1'=>['king'=>1]], $unit['beds']);
            $layout = $unit['layout'];
            $layout['living'] = 1;
            $layout['cooking'] = 'none';
            $layout['dining'] = 3;
            $layout['dining_seats'] = 2;
            $store->saveUnit(1, 1, $layout, $unit['beds'] + ['living:1'=>['sofa_bed'=>1]]);
            $updated = $store->unit(1);
            self::assertSame($unit['rooms']['bedroom:1'], $updated['rooms']['bedroom:1']);
            self::assertSame('configured', $updated['state']);
            self::assertSame('none', $updated['layout']['cooking']);
            self::assertSame(2, $updated['layout']['dining_seats']);
            self::assertArrayHasKey('dining_area:1', $updated['rooms']);
            try {
                $store->saveUnit(1, 1, $layout, []);
                self::fail('Stale revision accepted');
            } catch (ConflictHttpException) {
                self::assertSame($updated, $store->unit(1));
            }
            $store->saveUnit(1, 2, $unit['layout'], $unit['beds']);
            self::assertArrayNotHasKey('living:1', $store->unit(1)['rooms']);
            self::assertSame(2, (int)$db->fetchOne('SELECT COUNT(*) FROM unit_room WHERE active=0'));
            $store->saveCondo(1, 0, ['elevator'=>true,'gym'=>true,'pool'=>0,'parking'=>'firstCome'], ['gym'=>'09:00–21:00'], [20.62,-87.07]);
            $profile = $store->condo(1);
            self::assertSame([20.62,-87.07], $profile['coordinates']);
            self::assertSame(0, $profile['amenities']['pool']);
            self::assertTrue($profile['amenities']['gym']);
            self::assertTrue($profile['amenities']['elevator']);
            self::assertSame('09:00–21:00', $profile['amenityNotes']['gym']);
            $store->saveCondo(1, 1, ['gym'=>false,'elevator'=>false], $profile['amenityNotes'], null);
            $profile = $store->condo(1);
            self::assertFalse($profile['amenities']['gym']);
            self::assertFalse($profile['amenities']['elevator']);
            self::assertNull($profile['coordinates']);
            self::assertSame('09:00–21:00', $profile['amenityNotes']['gym']);
            foreach ([
                "UPDATE condo_configuration SET latitude=20",
                "UPDATE condo_area SET answer='2' WHERE code='gym'",
                'UPDATE unit_room_bed SET quantity=0',
                'UPDATE unit_layout SET bedroom=5',
                'DELETE FROM unit WHERE id=1',
            ] as $invalid) {
                try {
                    $db->executeStatement($invalid);
                    self::fail('Invalid write was accepted');
                } catch (\Doctrine\DBAL\Exception\DriverException $e) {
                    self::assertContains((int)$e->getCode(), [3819,1451]);
                }
            }
            try {
                $run('down');
                self::fail('Rollback should refuse populated tables');
            } catch (AbortMigration) {
                self::assertSame($profile, $store->condo(1));
            }
            self::assertSame($legacy, $db->fetchAllAssociative('SELECT * FROM unit ORDER BY id'));
        } finally {
            $db->rollBack();
        }
        self::assertNull($store->unit(1));
        self::assertNull($store->condo(1));
        self::pilot($db);
        $run('down');
        self::assertCount(2, $db->fetchFirstColumn('SHOW TABLES'));
    }

    private static function pilot(Connection $db): void
    {
        $db->beginTransaction();
        try {
            $files = new \App\Service\Storage\PrivateFiles(':memory:');
            $plan = new \App\Service\PropertyPhotos\RoomPlan($files);
            $source = ['type'=>'1 Bdr','baths'=>1,'pax'=>2];
            $draft = $plan->read(1, $source);
            $draft['layout'] = $draft['configuration']['layout'];
            $draft['rooms'][0]['beds'] = ['king'=>1];
            $before = $plan->save(1, $source, $draft);
            \App\Service\PropertyPhotos\CondoAmenities::save($files->db, 1, ['revision'=>0,'amenities'=>['gym'=>true]]);
            $store = new ConfigurationStore($db);
            $bridge = new \App\Service\PropertyConfiguration\LocalConfiguration($db, $store);
            $bridge->import($files);
            $bridge->refresh($files);
            self::assertSame(['king'=>1], $store->unit(1)['beds']['bedroom:1']);
            $before['layout'] = $before['configuration']['layout'];
            $before['rooms'][0]['beds'] = ['queen'=>2];
            $after = $bridge->saveUnit($files, $plan, 1, $source, $before);
            self::assertSame($before['rooms'][0]['id'], $after['rooms'][0]['id']);
            self::assertSame(['queen'=>2], $store->unit(1)['beds']['bedroom:1']);
            $bridge->saveCondo($files, 1, ['revision'=>1,'latitude'=>20.1,'longitude'=>-87.2], true);
            self::assertTrue($store->condo(1)['amenities']['gym']);
            $bridge->saveCondo($files, 1, ['revision'=>2,'amenities'=>['gym'=>false]], false);
            self::assertSame([20.1,-87.2], $store->condo(1)['coordinates']);
            $store->saveUnit(1, 2, $before['layout'], ['bedroom:1'=>['single'=>2]]);
            try {
                $after['layout'] = $before['layout'];
                $bridge->saveUnit($files, $plan, 1, $source, $after);
                self::fail('MySQL conflict missed');
            } catch (ConflictHttpException) {
                self::assertSame(2, $plan->read(1, $source)['revision']);
            }
            $bridge->refresh($files);
            self::assertSame(['single'=>2], $plan->read(1, $source)['rooms'][0]['beds']);
            self::assertSame(3, $plan->read(1, $source)['revision']);
        } finally {
            $db->rollBack();
        }
    }
}

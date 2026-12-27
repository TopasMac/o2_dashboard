<?php

declare(strict_types=1);

namespace App\Tests\Migration;

use App\Service\PropertyConfiguration\ExistingProperties;
use App\Service\Storage\{PropertyPackage,PropertyRelease,PrivateDisk,MediaRecovery};
use Doctrine\DBAL\Connection;
use Doctrine\Migrations\Configuration\Connection\ExistingConnection;
use Doctrine\Migrations\Configuration\Migration\ConfigurationArray;
use Doctrine\Migrations\DependencyFactory;
use Doctrine\Migrations\MigratorConfiguration;
use Doctrine\Migrations\Version\Version;
use PHPUnit\Framework\TestCase;


final class PropertyReleaseTest extends TestCase
{
    public function testRefusesMixedOrUnverifiedPackage(): void
    {
        $this->expectException(\LogicException::class);
        PropertyPackage::open(__FILE__, str_repeat('a',64));
    }

    // Exercise Doctrine's actual ledger and planner for the new migrations only.
    private static function migrateFixture(Connection $db): \Closure
    {
        $dir = dirname(__DIR__, 2).'/migrations';
        $website = ['20261227000100', '20261227000200'];
        $property = ['20261227000400', '20261227000500', '20261227000600'];
        $combined = is_file("$dir/Version{$website[0]}.php");
        self::assertSame($combined, is_file("$dir/Version{$website[1]}.php"));
        $class = static fn (string $v) => 'DoctrineMigrations\\Version'.$v;
        $versions = $combined ? array_merge($website, $property) : $property;
        foreach ($versions as $version) {
            require_once "$dir/Version$version.php";
        }
        $factory = DependencyFactory::fromConnection(
            new ConfigurationArray(['migrations' => array_map($class, $versions)]),
            new ExistingConnection($db)
        );
        $factory->getMetadataStorage()->ensureInitialized();
        $planner = $factory->getMigrationPlanCalculator();
        $latest = new Version($class($property[2]));
        $run = static function (Version $until, array $expected) use ($factory, $planner, $class): void {
            $plan = $planner->getPlanUntilVersion($until);
            self::assertSame(array_map($class, $expected),
                array_map(static fn ($step) => (string) $step->getVersion(), $plan->getItems()));
            $factory->getMigrator()->migrate($plan, new MigratorConfiguration());
        };
        $snapshot = static function () use ($db, $combined): array {
            $rows = [];
            if ($combined) {
                foreach (['communications_checkpoint','communications_inbox','website_inquiry','website_mail','website_throttle'] as $table) {
                    $rows[$table] = $db->fetchAllAssociative("SELECT * FROM $table");
                }
            }
            return $rows;
        };
        if ($combined) {
            $run(new Version($class($website[1])), $website);
            // The website DDL implicitly commits in MySQL. Model a separate deployment
            // with a fresh connection, then require its ledger to survive reconnect.
            $db->close();
            self::assertSame('unit_fixture', $db->fetchOne('SELECT DATABASE()'));
            self::assertCount(2, $factory->getMetadataStorage()->getExecutedMigrations());
            $db->executeStatement("INSERT INTO communications_inbox VALUES ('fixture','{}',1)");
            $db->executeStatement("INSERT INTO website_inquiry VALUES ('fixture','test','contact','en','test@example.invalid','{}',1)");
            $db->executeStatement("INSERT INTO website_mail VALUES ('fixture','admin',0,1,NULL)");
            $db->executeStatement("INSERT INTO website_throttle VALUES ('fixture',1,1)");
        }
        $before = $snapshot();
        $run($latest, $property);
        return static function () use ($factory, $versions, $planner, $latest, $snapshot, $before): void {
            self::assertCount(count($versions), $factory->getMetadataStorage()->getExecutedMigrations());
            self::assertCount(0, $planner->getPlanUntilVersion($latest));
            self::assertSame($before, $snapshot());
            echo 'Doctrine pending 0, website tables preserved: '.count($before).PHP_EOL;
        };
    }

    public static function exercise(Connection $db, string $path): void
    {
        if ($db->fetchOne('SELECT DATABASE()') !== 'unit_fixture' || $db->fetchFirstColumn('SHOW TABLES')
            || $db->getParams()['user'] !== 'fixture' || $db->getParams()['host'] !== '127.0.0.1'
            || (int)$db->getParams()['port']===3308) throw new \LogicException('Disposable fixture required.');
        $seed = json_decode(file_get_contents($path.'/fixture.json'),true,32,JSON_THROW_ON_ERROR);
        $package = PropertyPackage::open($path.'/pilot.zip',$seed['sha256']);
        $db->executeStatement('CREATE TABLE condo(id INT PRIMARY KEY,condo_name VARCHAR(255))');
        $db->executeStatement('CREATE TABLE unit(id INT PRIMARY KEY,unit_name VARCHAR(255),condo_id INT,status VARCHAR(32),
            date_ended DATE,type VARCHAR(100),baths VARCHAR(30),pax INT,beds INT,bed_config TEXT)');
        $checkMigrations = self::migrateFixture($db);
        foreach ($seed['condos'] as $id) $db->insert('condo',['id'=>$id,'condo_name'=>$id===3?'5aLia':'Fixture']);
        foreach ($seed['units'] as $row) $db->insert('unit',$row+['unit_name'=>$row['id']===1?'5aLia_13':'Fixture']);
        $db->executeStatement('ALTER TABLE unit_room AUTO_INCREMENT=501');
        $db->executeStatement('ALTER TABLE condo_area AUTO_INCREMENT=701');
        $dir = sys_get_temp_dir().'/hausin-release-'.bin2hex(random_bytes(12));
        if (!mkdir($dir,0700)) throw new \RuntimeException();
        try {
            $disk = new PrivateDisk($dir);
            $transfer = new PropertyRelease($db,$disk);
            $db->update('unit',['condo_id'=>null],['id'=>1]);
            try {
                $transfer->run($package,true);
                self::fail('Wrong parent accepted');
            } catch (\LogicException $e) { self::assertSame('Pilot identity mismatch.',$e->getMessage()); }
            $db->update('unit',['condo_id'=>3],['id'=>1]);
            $legacy = static fn () => [$db->fetchAllAssociative('SELECT * FROM unit ORDER BY id'),$db->fetchAllAssociative('SELECT * FROM condo ORDER BY id')];
            $before = $legacy();
            self::assertSame('ready',$transfer->run($package));
            self::assertCount(0,glob("$dir/*"));
            self::assertSame(0,$db->fetchOne('SELECT COUNT(*) FROM unit_layout'));
            PropertyReleaseCommandTest::exercise($db, $disk, $path, $seed);
            $properties = new ExistingProperties($db);
            $repeat = $properties->run();
            self::assertSame(count($seed['preview']['eligible']),$db->fetchOne("SELECT COUNT(*) FROM unit_layout WHERE state='suggested'"));
            self::assertSame([], $properties->run(true,$repeat['digest'])['eligible']);
            self::assertSame([], $properties->run(true,$repeat['digest'])['condos']);
            self::assertSame('verified',$transfer->run($package,true));
            self::assertSame($before,$legacy());
            self::assertCount(60,glob("$dir/*"));
            self::assertSame(0,$db->fetchOne('SELECT COUNT(*) FROM condo_area WHERE condo_id<>3 AND answer IS NOT NULL'));
            $health = (new MediaRecovery($db,$disk))->verify();
            self::assertSame(60,$health['checked']);
            self::assertSame(0,$health['failed']);
            self::assertSame(0,MediaRecovery::report($db)['pending']);
            $db->executeStatement("UPDATE media_asset SET caption='new local edit' LIMIT 1");
            try {
                $transfer->run($package,true);
                self::fail('Modified gallery accepted');
            } catch (\LogicException $e) { self::assertSame('Destination differs from package.',$e->getMessage()); }
            $checkMigrations();
            echo "Verified release, shifted room/area IDs, repeat safety, conflict refusal, 60 files and unchanged legacy rows\n";
        } finally {
            foreach (glob("$dir/*") as $file) unlink($file);
            rmdir($dir);
        }
    }
}

<?php

declare(strict_types=1);

namespace App\Tests\Migration;

use App\Service\PropertyConfiguration\ExistingProperties;
use App\Command\PropertyReleaseCommand;
use App\Service\Storage\{PrivateObjects, ProductionStorage, ReleaseTarget};
use Doctrine\DBAL\{Connection, DriverManager};
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Tester\CommandTester;

final class PropertyReleaseCommandTest extends TestCase
{
    public function testRejectsDevelopmentAndMissingApprovalBeforeStorageAccess(): void
    {
        $db = DriverManager::getConnection(['driver'=>'pdo_sqlite', 'memory'=>true]);
        $target = new ProductionStorage($db, 'dev', '1', 'local');
        $tester = new CommandTester(new PropertyReleaseCommand($db, $target, '/missing'));
        $args = ['operation'=>'pilot','--target'=>'production','--database'=>'local','--sha256'=>str_repeat('a',64)];
        self::assertSame(2, $tester->execute($args + ['--apply'=>true]));
        self::assertSame(2, $tester->execute($args + ['--approve'=>str_repeat('b',64)]));
        self::assertSame(2, $tester->execute(['--target'=>'development'] + $args));
        self::assertSame(2, $tester->execute(['operation'=>'all'] + $args));
        self::assertSame(1, $tester->execute($args));
        self::assertFalse($db->isConnected());
    }

    public static function exercise(Connection $db, PrivateObjects $disk, string $path, array $seed): void
    {
        $target = new class($disk) implements ReleaseTarget {
            public function __construct(private PrivateObjects $disk) {}
            public function releaseObjects(string $database): PrivateObjects
            {
                if ($database !== 'unit_fixture') throw new \LogicException();
                return $this->disk;
            }
        };
        $tester = new CommandTester(new PropertyReleaseCommand($db, $target, $path));
        $pilot = ['operation'=>'pilot','--target'=>'production','--database'=>'unit_fixture','--sha256'=>$seed['sha256']];
        $backfill = ['operation'=>'backfill'] + $pilot;
        $run = static function (array $args, int $status = 0) use ($tester): array {
            if ($tester->execute($args) !== $status) {
                throw new \LogicException('Unexpected CLI result for '.$args['operation'].' (expected '.$status.').');
            }
            return $status ? [] : json_decode($tester->getDisplay(),true,32,JSON_THROW_ON_ERROR);
        };
        $run(['--database'=>'wrong'] + $pilot,1);
        $run(['--sha256'=>str_repeat('0',64)] + $pilot,1);
        $run($backfill,1);
        $db->executeStatement('CREATE TABLE user (id INT PRIMARY KEY,email VARCHAR(180),roles JSON,is_enabled BOOLEAN)');
        $run($pilot,1);
        $db->insert('user',['id'=>1,'email'=>'admin@example.invalid','roles'=>'["ROLE_ADMIN"]','is_enabled'=>1]);
        $run($backfill,1);
        $db->update('user',['is_enabled'=>0],['id'=>1]);
        $run($pilot,1);
        $db->update('user',['is_enabled'=>1],['id'=>1]);
        $other = DriverManager::getConnection($db->getParams());
        try {
            self::assertSame(1, $other->fetchOne("SELECT GET_LOCK('hausin.property.release',0)"));
            $run($pilot,1);
        } finally {
            $other->close();
        }
        $preview = $run($pilot);
        self::assertSame('ready',$preview['state']);
        self::assertSame(0,$db->fetchOne('SELECT COUNT(*) FROM media_asset'));
        $apply = ['--apply'=>true,'--approve'=>$preview['approval']];
        $db->update('user',['email'=>'other@example.invalid'],['id'=>1]);
        $run($apply + $pilot,1);
        $db->update('user',['email'=>'admin@example.invalid'],['id'=>1]);
        self::assertSame(0,$db->fetchOne('SELECT COUNT(*) FROM unit_layout'));
        self::assertSame('transferred',$run($apply + $pilot)['state']);
        self::assertSame('verified',$run($pilot)['state']);
        $run($apply + $pilot,1);
        $run($apply + $backfill,1);
        $properties = new ExistingProperties($db);
        $preview = $properties->run();
        self::assertEquals($seed['preview'],$preview);
        try {
            $properties->run(true,str_repeat('0',64));
            self::fail('Unreviewed backfill accepted');
        } catch (\LogicException $e) { self::assertSame('Backfill preview changed.',$e->getMessage()); }
        self::assertSame(1,$db->fetchOne('SELECT COUNT(*) FROM unit_layout'));
        $plan = $run($backfill);
        self::assertEquals($preview,$plan['plan']);
        self::assertSame(1,$db->fetchOne('SELECT COUNT(*) FROM unit_layout'));
        $approved = ['--apply'=>true,'--approve'=>$plan['approval']] + $backfill;
        $db->insert('condo',['id'=>999999,'condo_name'=>'new fixture']);
        $run($approved,1);
        $db->delete('condo',['id'=>999999]);
        self::assertSame('applied',$run($approved)['state']);
        self::assertSame('complete',$run($backfill)['state']);
        echo "Verified CLI preview, creator drift, separate approvals, stale plans and repeat safety\n";
    }
}

<?php

declare(strict_types=1);

namespace App\Tests\Entity;

use App\Entity\{MyTask, MyTaskActivity, Unit, User};
use Doctrine\DBAL\{DriverManager, Schema\Schema};
use Doctrine\ORM\{EntityManager, ORMSetup};
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

final class MyTaskMappingTest extends TestCase
{
    public function testActivityIsPrivateAndMigrationPreservesHistory(): void
    {
        $db = DriverManager::getConnection(['driver'=>'pdo_mysql', 'serverVersion'=>'8.0.43']);
        $em = new EntityManager($db, ORMSetup::createAttributeMetadataConfiguration([dirname(__DIR__, 2).'/src/Entity'], true));
        $meta = $em->getClassMetadata(MyTaskActivity::class);
        self::assertSame('my_task_activity', $meta->getTableName());
        self::assertSame([], (new \ReflectionClass(MyTaskActivity::class))->getAttributes(\ApiPlatform\Metadata\ApiResource::class));
        self::assertSame(MyTask::class, $meta->getAssociationTargetClass('task'));
        self::assertSame('RESTRICT', $meta->getAssociationMapping('task')->joinColumns[0]->onDelete);
        require_once dirname(__DIR__, 2).'/migrations/Version20261219000200.php';
        $migration = new \DoctrineMigrations\Version20261219000200($db, new NullLogger());
        $migration->up(new Schema());
        self::assertCount(1, $migration->getSql());
        self::assertStringStartsWith('CREATE TABLE my_task_activity', $migration->getSql()[0]->getStatement());
        $this->expectException(\Doctrine\Migrations\Exception\AbortMigration::class);
        $migration->down(new Schema());
    }

    public function testPrivateEntityAndAdditiveMigration(): void
    {
        $db = DriverManager::getConnection(['driver' => 'pdo_mysql', 'serverVersion' => '8.0.43']);
        $em = new EntityManager($db, ORMSetup::createAttributeMetadataConfiguration([dirname(__DIR__, 2).'/src/Entity'], true));
        $meta = $em->getClassMetadata(MyTask::class);
        self::assertSame('my_task', $meta->getTableName());
        self::assertSame([], (new \ReflectionClass(MyTask::class))->getAttributes(\ApiPlatform\Metadata\ApiResource::class));
        self::assertSame(500, $meta->getFieldMapping('description')->length);
        foreach (['assignedTo'=>User::class, 'createdBy'=>User::class, 'unit'=>Unit::class] as $name => $target) {
            self::assertSame($target, $meta->getAssociationTargetClass($name));
            self::assertSame('RESTRICT', $meta->getAssociationMapping($name)->joinColumns[0]->onDelete);
        }

        require_once dirname(__DIR__, 2).'/migrations/Version20261218000100.php';
        $migration = new \DoctrineMigrations\Version20261218000100($db, new NullLogger());
        $migration->up(new Schema());
        self::assertCount(1, $migration->getSql());
        self::assertStringStartsWith('CREATE TABLE my_task', $migration->getSql()[0]->getStatement());
        self::assertFalse($db->isConnected());
        $this->expectException(\Doctrine\Migrations\Exception\AbortMigration::class);
        $migration->down(new Schema());
    }
}

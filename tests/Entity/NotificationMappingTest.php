<?php

namespace App\Tests\Entity;

use App\Entity\{Notification, NotificationUserState};
use Doctrine\DBAL\{DriverManager, Schema\Schema};
use Doctrine\ORM\Mapping\{ClassMetadata, Driver\AttributeDriver, UnderscoreNamingStrategy};
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

final class NotificationMappingTest extends TestCase
{
    public function testPrivateEntitiesAndUniqueRecipientAndEventIdentity(): void
    {
        $driver = new AttributeDriver([dirname(__DIR__, 2).'/src/Entity']);
        $event = new ClassMetadata(Notification::class, new UnderscoreNamingStrategy());
        $event->initializeReflection(new \Doctrine\Persistence\Mapping\RuntimeReflectionService());
        $driver->loadMetadataForClass(Notification::class, $event);
        self::assertSame(['source', 'notification_type', 'external_id'], $event->table['uniqueConstraints']['uniq_notification_event']['columns']);
        $state = new ClassMetadata(NotificationUserState::class, new UnderscoreNamingStrategy());
        $state->initializeReflection(new \Doctrine\Persistence\Mapping\RuntimeReflectionService());
        $driver->loadMetadataForClass(NotificationUserState::class, $state);
        self::assertSame(['notification', 'user'], $state->identifier);
        self::assertSame('RESTRICT', $state->getAssociationMapping('notification')->joinColumns[0]->onDelete);
        self::assertSame('CASCADE', $state->getAssociationMapping('user')->joinColumns[0]->onDelete);
        foreach ([Notification::class, NotificationUserState::class] as $class) self::assertSame([], (new \ReflectionClass($class))->getAttributes(\ApiPlatform\Metadata\ApiResource::class));
    }

    public function testMigrationIsAdditiveAndRollbackRetainsHistory(): void
    {
        require_once dirname(__DIR__, 2).'/migrations/Version20261204000100.php';
        $db = DriverManager::getConnection(['driver' => 'pdo_mysql', 'serverVersion' => '8.0.43']);
        $migration = new \DoctrineMigrations\Version20261204000100($db, new NullLogger());
        $migration->up(new Schema());
        self::assertCount(2, $migration->getSql());
        foreach ($migration->getSql() as $sql) self::assertStringStartsWith('CREATE TABLE notification', $sql->getStatement());
        self::assertFalse($db->isConnected());
        $this->expectException(\Doctrine\Migrations\Exception\AbortMigration::class);
        $migration->down(new Schema());
    }
}

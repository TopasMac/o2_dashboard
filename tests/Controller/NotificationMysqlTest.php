<?php

declare(strict_types=1);

namespace App\Tests\Controller;

use App\Entity\{Notification, NotificationUserState, User};
use App\Kernel;
use App\Service\{NotificationClock, NotificationStore};
use App\Tests\Support\NotificationDatabase;
use Doctrine\DBAL\{DriverManager, Schema\Schema};
use PHPUnit\Framework\Attributes\IgnoreDeprecations;
use Psr\Log\NullLogger;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\DependencyInjection\Loader\Configurator\ContainerConfigurator;
use Symfony\Component\Dotenv\Dotenv;
use Symfony\Component\HttpFoundation\Request;

/** Real migration, ORM hydration and JWT firewall, against an empty disposable database only. */
final class NotificationMysqlTest extends KernelTestCase
{
    protected static function getKernelClass(): string { return NotificationTestKernel::class; }

    #[IgnoreDeprecations]
    public function testMigrationAndAuthenticatedLifecycleOnDisposableMysql(): void
    {
        $port = getenv('NOTIFICATION_DISPOSABLE_MYSQL_PORT');
        if (!$port) self::markTestSkipped('Requires an empty, separately created disposable MySQL container.');
        self::assertMatchesRegularExpression('/^[0-9]{4,5}$/D', $port);
        self::assertNotContains((int) $port, [3306, 3307, 3308]);
        $db = DriverManager::getConnection(['driver' => 'pdo_mysql', 'host' => '127.0.0.1', 'port' => (int) $port, 'dbname' => 'owners2_dev', 'user' => 'root', 'password' => '']);
        self::assertSame([], $db->createSchemaManager()->listTableNames(), 'Refuse a non-empty database, including any snapshot.');
        $db->executeStatement('CREATE TABLE user (id INT NOT NULL PRIMARY KEY, email VARCHAR(180) NOT NULL UNIQUE, roles JSON NOT NULL, is_enabled TINYINT(1) NOT NULL, password VARCHAR(255) NOT NULL, name VARCHAR(100) DEFAULT NULL, plain_password VARCHAR(120) DEFAULT NULL, employee_id INT DEFAULT NULL) ENGINE=InnoDB');
        $db->executeStatement('CREATE TABLE employee (id INT NOT NULL PRIMARY KEY) ENGINE=InnoDB');
        $db->executeStatement('CREATE TABLE unit (id INT NOT NULL PRIMARY KEY, unit_name VARCHAR(255) UNIQUE) ENGINE=InnoDB');
        foreach (['20261129000000', '20261129000100', '20261218000200', '20261218000300'] as $version) {
            require_once dirname(__DIR__, 2).'/migrations/Version'.$version.'.php';
            $class = 'DoctrineMigrations\\Version'.$version;
            $migration = new $class($db, new NullLogger());
            $migration->up(new Schema());
            foreach ($migration->getSql() as $sql) $db->executeStatement($sql->getStatement());
        }
        require_once dirname(__DIR__, 2).'/migrations/Version20261204000100.php';
        $migration = new \DoctrineMigrations\Version20261204000100($db, new NullLogger());
        $migration->up(new Schema());
        foreach ($migration->getSql() as $sql) $db->executeStatement($sql->getStatement());
        $table = $db->createSchemaManager()->introspectTable('notification_user_state');
        self::assertSame(['notification_id', 'user_id'], $table->getPrimaryKey()->getColumns());
        self::assertCount(2, $table->getForeignKeys());
        $password = password_hash('synthetic-notification-password', PASSWORD_BCRYPT, ['cost' => 4]);
        foreach ([1 => ['ROLE_ADMIN'], 2 => ['ROLE_ADMIN'], 3 => ['ROLE_MANAGER'], 4 => ['ROLE_POWER_AUTOMATE'], 5 => ['ROLE_EMPLOYEE'], 6 => ['ROLE_CLIENT'], 7 => ['ROLE_POWER_AUTOMATE', 'ROLE_ADMIN']] as $id => $roles) {
            $db->insert('user', ['id' => $id, 'email' => 'synthetic-'.$id.'@owners2.local', 'roles' => json_encode($roles), 'is_enabled' => 1, 'password' => $password]);
        }
        (new Dotenv())->bootEnv(dirname(__DIR__, 2).'/.env');
        self::assertSame('dev', $_ENV['APP_ENV']);
        self::assertSame('smtp://127.0.0.1:1025', $_ENV['MAILER_DSN']);
        self::bootKernel(['environment' => 'dev']);
        try {
            $container = self::getContainer();
            $em = $container->get('doctrine')->getManager();
            self::assertSame((int) $port, $em->getConnection()->getParams()['port']);
            self::assertSame('owners2_dev', $em->getConnection()->getDatabase());
            $request = function (string $path, string $method, mixed $payload, ?string $token, int $expected): array {
                $server = ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'];
                if ($token) $server['HTTP_AUTHORIZATION'] = 'Bearer '.$token;
                $r = self::$kernel->handle(Request::create($path, $method, server: $server, content: json_encode($payload)));
                self::assertSame($expected, $r->getStatusCode(), $r->getContent());
                return json_decode($r->getContent(), true, flags: JSON_THROW_ON_ERROR);
            };
            $tokens = [];
            foreach (range(1, 7) as $id) {
                $tokens[$id] = $request('/api/login_check', 'POST', ['email' => 'synthetic-'.$id.'@owners2.local', 'password' => 'synthetic-notification-password'], null, 200)['token'];
            }
            $p = NotificationDatabase::payload();
            $request('/api/notifications/import', 'POST', $p, null, 401);
            $request('/api/notifications', 'GET', [], null, 401);
            foreach ([3, 5, 6] as $id) {
                $request('/api/notifications/import', 'POST', $p, $tokens[$id], 403);
                $request('/api/notifications', 'GET', [], $tokens[$id], 403);
                $request('/api/notifications/state', 'POST', ['action' => 'read', 'ids' => [1]], $tokens[$id], 403);
            }
            foreach ([4, 7] as $id) {
                $request('/api/notifications', 'GET', [], $tokens[$id], 401);
                $request('/api/notifications/state', 'POST', ['action' => 'read', 'ids' => [1]], $tokens[$id], 401);
                $request('/api/units', 'GET', [], $tokens[$id], 401);
            }
            // The pre-existing rating import remains on the exact allowlist; invalid input causes no DB write.
            $request('/api/airbnb-review-ratings/import', 'POST', (object) [], $tokens[4], 422);
            $created = $request('/api/notifications/import', 'POST', $p, $tokens[4], 201);
            $id = $created['id'];
            self::assertSame('duplicate', $request('/api/notifications/import', 'POST', $p, $tokens[4], 200)['status']);
            $request('/api/notifications/import', 'POST', array_replace($p, ['guest_name' => 'Different synthetic guest']), $tokens[4], 409);
            $inbox = $request('/api/notifications', 'GET', [], $tokens[1], 200);
            self::assertSame(1, $inbox['unread_count']); self::assertNull($inbox['items'][0]['read_at']);
            self::assertSame(0, $request('/api/notifications', 'GET', [], $tokens[2], 200)['total']);
            $request('/api/notifications/state', 'POST', ['action' => 'read', 'ids' => [$id]], $tokens[2], 404);
            $request('/api/notifications/state', 'POST', ['action' => 'read', 'ids' => [$id], 'user_id' => 2], $tokens[1], 400);
            $request('/api/notifications/state', 'POST', ['action' => 'read', 'ids' => [$id]], $tokens[1], 200);
            $request('/api/notifications/state', 'POST', ['action' => 'archive', 'ids' => [$id]], $tokens[1], 200);
            $archived = $request('/api/notifications?view=archived', 'GET', [], $tokens[1], 200);
            self::assertSame($p['action_url'], $archived['items'][0]['action_url']);
            $request('/api/notifications/state', 'POST', ['action' => 'restore', 'ids' => [$id]], $tokens[1], 200);
            $request('/api/notifications/state', 'POST', ['action' => 'unread', 'ids' => [$id]], $tokens[1], 200);
            // Use a real MySQL UPDATE boundary and archive unread rows without invoking external systems.
            $db->update('notification_user_state', ['auto_archive_at' => '2026-01-01 00:00:00'], ['notification_id' => $id]);
            self::assertSame(0, $request('/api/notifications', 'GET', [], $tokens[1], 200)['total']);
            self::assertSame(1, $request('/api/notifications?view=archived', 'GET', [], $tokens[1], 200)['total']);
            // ORM mappings hydrate against the migration SQL; neither entity has a generic API resource.
            self::assertInstanceOf(Notification::class, $em->find(Notification::class, $id));
            self::assertInstanceOf(NotificationUserState::class, $em->getRepository(NotificationUserState::class)->findOneBy(['notification' => $id, 'user' => 1]));
            // Published reviews use the same restricted endpoint and create a permanent rating even with unknown dates.
            $published = \App\Tests\Service\PublishedReviewNotificationTest::payload($p['external_id']);
            $db->insert('unit', ['id' => 777, 'unit_name' => 'Amira_A211C']);
            $published['unit_name'] = 'Amira_C211A';
            unset($published['guest_name'], $published['unit_id']);
            $published['check_in'] = null;
            $published['check_out'] = null;
            $tablesBefore = $db->createSchemaManager()->listTableNames();
            $publishedId = $request('/api/notifications/import', 'POST', $published, $tokens[4], 201)['id'];
            self::assertNotSame($id, $publishedId, 'Identity includes type, not just Airbnb ID.');
            self::assertSame('duplicate', $request('/api/notifications/import', 'POST', $published, $tokens[4], 200)['status']);
            $request('/api/notifications/import', 'POST', array_replace($published, ['rating' => 1]), $tokens[4], 409);
            $request('/api/notifications/import', 'POST', array_replace($published, ['rating' => 6]), $tokens[4], 422);
            $request('/api/airbnb-reviews', 'GET', [], null, 401);
            $request('/api/airbnb-reviews', 'GET', [], $tokens[3], 403);
            $request('/api/airbnb-reviews', 'GET', [], $tokens[4], 401);
            $reviews = $request('/api/airbnb-reviews', 'GET', [], $tokens[1], 200)['items'];
            self::assertCount(1, $reviews);
            self::assertSame('Amira_A211C', $reviews[0]['unit']);
            self::assertSame('2026-11-29', $reviews[0]['published']);
            self::assertNull($reviews[0]['checkout']);
            self::assertNull($reviews[0]['guest']);
            self::assertSame(4, $reviews[0]['rating']);
            self::assertSame($p['external_id'], $reviews[0]['id']);
            $publishedRows = $request('/api/notifications', 'GET', [], $tokens[1], 200)['items'];
            self::assertSame('View review', $publishedRows[0]['action_label']);
            self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM reviews_airbnb_rating WHERE airbnb_review_id = ? AND rating = 4 AND unit_id = 777 AND guest_name IS NULL AND check_in IS NULL AND check_out IS NULL', [$published['external_id']]));
            self::assertSame(4, $publishedRows[0]['payload']['rating']);
            self::assertNull($publishedRows[0]['payload']['unit_id']);
            self::assertNull($publishedRows[0]['payload']['check_in']);
            self::assertNull($publishedRows[0]['payload']['check_out']);
            self::assertSame($tablesBefore, $db->createSchemaManager()->listTableNames());
            $money = \App\Tests\Service\MoneySentNotificationTest::payload();
            $money['booking_dates'] = null;
            $request('/api/notifications/import', 'POST', $money, null, 401);
            $request('/api/notifications/import', 'POST', $money, $tokens[3], 403);
            $moneyId = $request('/api/notifications/import', 'POST', $money, $tokens[4], 201)['id'];
            self::assertSame($moneyId, $request('/api/notifications/import', 'POST', $money, $tokens[4], 200)['id']);
            $request('/api/notifications/import', 'POST', array_replace($money, ['amount' => 5000]), $tokens[4], 409);
            $request('/api/notifications/import', 'POST', array_replace($money, ['amount' => -1]), $tokens[4], 422);
            $moneyRows = array_values(array_filter($request('/api/notifications', 'GET', [], $tokens[1], 200)['items'], fn ($row) => $row['id'] === $moneyId));
            self::assertSame('normal', $moneyRows[0]['priority']);
            self::assertSame(4815.5, $moneyRows[0]['payload']['amount']);
            self::assertSame($money['listing_name'], $moneyRows[0]['payload']['listing_name']);
            self::assertNull($moneyRows[0]['payload']['booking_dates']);
            self::assertSame($tablesBefore, $db->createSchemaManager()->listTableNames());
            $db->update('user', ['is_enabled' => 0], ['id' => 4]); $em->clear();
            $request('/api/notifications/import', 'POST', $p, $tokens[4], 401);
            // Both uniqueness constraints are exercised on the actual engine.
            try { $db->insert('notification_user_state', ['notification_id' => $id, 'user_id' => 1, 'auto_archive_at' => '2027-01-01 00:00:00']); self::fail('Expected recipient uniqueness'); }
            catch (\Doctrine\DBAL\Exception\UniqueConstraintViolationException) { self::assertTrue(true); }
            $copy = $db->fetchAssociative('SELECT * FROM notification WHERE id = ?', [$id]); unset($copy['id']);
            try { $db->insert('notification', $copy); self::fail('Expected event uniqueness'); }
            catch (\Doctrine\DBAL\Exception\UniqueConstraintViolationException) { self::assertTrue(true); }
            $db->delete('user', ['id' => 1]);
            self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM notification_user_state'));
            self::assertSame(3, (int) $db->fetchOne('SELECT COUNT(*) FROM notification')); // All event history retained.
        } finally {
            self::ensureKernelShutdown(); $db->close();
        }
    }
}

class NotificationTestKernel extends Kernel
{
    public function getProjectDir(): string { return dirname(__DIR__, 2); }
    public function getCacheDir(): string { return $this->getProjectDir().'/var/cache/notification_test_'.getenv('NOTIFICATION_DISPOSABLE_MYSQL_PORT'); }
    protected function configureContainer(ContainerConfigurator $container): void
    {
        parent::configureContainer($container);
        $port = (int) getenv('NOTIFICATION_DISPOSABLE_MYSQL_PORT');
        if ($port < 1024 || in_array($port, [3306, 3307, 3308], true)) throw new \LogicException('Disposable test port required.');
        $container->extension('framework', ['test' => true]);
        $container->extension('doctrine', ['dbal' => ['url' => 'mysql://root@127.0.0.1:'.$port.'/owners2_dev?serverVersion=8.0.43&charset=utf8mb4', 'options' => [1002 => "SET time_zone = '+00:00'"]]]);
        $container->parameters()->set('env(DASHBOARD_NOTIFICATION_ADMIN_USER_ID)', '1');
    }
}

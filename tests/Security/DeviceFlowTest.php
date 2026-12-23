<?php

namespace App\Tests\Security;

use App\Entity\User;
use App\Kernel;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\Tools\SchemaTool;
use DoctrineMigrations\Version20261223000100;
use PHPUnit\Framework\Attributes\IgnoreDeprecations;
use Psr\Log\NullLogger;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\HttpFoundation\{Request, Response};
use Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface;

final class DeviceFlowTest extends KernelTestCase
{
    protected static function getKernelClass(): string { return Kernel::class; }

    private function send(string $path, array $body = [], array $cookies = [], string $token = '', string $method = 'POST'): Response
    {
        $headers = ['HTTP_ORIGIN' => 'https://app.myhausin.com', 'HTTP_X_DEVICE_SESSION' => '1', 'CONTENT_TYPE' => 'application/json'];
        if ($token) $headers['HTTP_AUTHORIZATION'] = 'Bearer '.$token;
        $request = Request::create($path, $method, [], $cookies, [], $headers, json_encode($body));
        $response = self::$kernel->handle($request);
        if ($response->getStatusCode() === 500) self::fail(substr(strip_tags($response->getContent()), 0, 250));
        return $response;
    }

    #[\PHPUnit\Framework\Attributes\BackupGlobals(true)]
    #[IgnoreDeprecations]
    public function testLoginRenewAndRevoke(): void
    {
        require_once dirname(__DIR__, 2).'/migrations/Version20261223000100.php';
        $_SERVER['DATABASE_URL'] = 'sqlite:///:memory:';
        $_SERVER['APP_SECRET'] = 'synthetic';
        $key = openssl_pkey_new(['private_key_bits' => 2048]);
        openssl_pkey_export($key, $private);
        $_SERVER['JWT_SECRET_KEY'] = $private;
        $_SERVER['JWT_PUBLIC_KEY'] = openssl_pkey_get_details($key)['key'];
        $_SERVER['JWT_PASSPHRASE'] = '';
        $_SERVER['MESSENGER_TRANSPORT_DSN'] = 'in-memory://';
        $_SERVER['MAILER_DSN'] = 'null://null';
        // Warm the test container before replacing its MySQL connection (including driver options).
        self::bootKernel();
        self::ensureKernelShutdown();
        self::bootKernel();
        $container = self::getContainer();
        $container->set(\App\EventListener\UnitMediaUpdateListener::class, $this->createStub(\App\EventListener\UnitMediaUpdateListener::class));
        $db = \Doctrine\DBAL\DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $container->set('doctrine.dbal.default_connection', $db);
        $em = $container->get(EntityManagerInterface::class);
        self::assertSame($db, $em->getConnection());
        self::assertSame('pdo_sqlite', $db->getParams()['driver']);
        self::assertTrue($db->getParams()['memory']);
        (new SchemaTool($em))->createSchema([$em->getClassMetadata(User::class)]);
        $migration = new Version20261223000100($db, new NullLogger());
        $migration->up(new Schema());
        foreach ($migration->getSql() as $sql) $db->executeStatement($sql->getStatement());
        $user = (new User())->setRoles(['ROLE_ADMIN'])->setEmail('admin@example.invalid');
        $user->setPassword($container->get(UserPasswordHasherInterface::class)->hashPassword($user, 'synthetic'));
        $em->persist($user);
        $em->flush();
        $first = $this->send('/api/login_check', ['email' => $user->getEmail(), 'password' => 'synthetic']);
        self::assertSame(200, $first->getStatusCode());
        $firstId = json_decode($first->getContent(), true)['deviceSession'];
        self::assertSame(401, $this->send('/api/admin/devices', [], [], '', 'GET')->getStatusCode());
        $user = $em->find(User::class, $user->getId());
        $user->setIsEnabled(false);
        $em->flush();
        $user->setIsEnabled(true);
        $em->flush();
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM device_session'));
        self::assertSame(401, $this->send('/api/device/renew', ['id' => $firstId], [
            $first->headers->getCookies()[0]->getName() => $first->headers->getCookies()[0]->getValue(),
        ])->getStatusCode());
        $login = $this->send('/api/login_check', ['email' => $user->getEmail(), 'password' => 'synthetic']);
        self::assertSame(200, $login->getStatusCode());
        $data = json_decode($login->getContent(), true);
        self::assertArrayHasKey('deviceSession', $data);
        $cookie = $login->headers->getCookies()[0];
        self::assertTrue($cookie->isHttpOnly() && $cookie->isSecure());
        $cookies = [$cookie->getName() => $cookie->getValue()];
        $badOrigin = Request::create('/api/device/renew', 'POST', [], $cookies, [], [
            'HTTP_ORIGIN' => 'https://untrusted.invalid', 'HTTP_X_DEVICE_SESSION' => '1',
        ], json_encode(['id' => $data['deviceSession']]));
        self::assertSame(401, self::$kernel->handle($badOrigin)->getStatusCode());
        $body = ['id' => $data['deviceSession'], 'active' => true];
        self::assertSame(401, $this->send('/api/device/renew', $body)->getStatusCode());
        self::assertSame(401, $this->send('/api/device/logout', $body)->getStatusCode());
        self::assertSame(401, $this->send('/api/device/logout', $body, [
            $cookie->getName() => $body['id'].'.'.str_repeat('0', 64),
        ])->getStatusCode());
        self::assertSame(401, $this->send('/api/device/logout', ['id' => str_repeat('0', 32)], $cookies)->getStatusCode());
        $renew = $this->send('/api/device/renew', $body, $cookies);
        self::assertSame(200, $renew->getStatusCode());
        $jwt = json_decode($renew->getContent(), true)['token'];
        self::assertSame(200, $this->send('/api/admin/devices', [], [], $jwt, 'GET')->getStatusCode());
        self::assertSame(200, $this->send('/api/admin/devices/'.$body['id'], [], [], $jwt, 'DELETE')->getStatusCode());
        self::assertSame(401, $this->send('/api/admin/devices', [], [], $data['token'], 'GET')->getStatusCode());
        self::assertSame(401, $this->send('/api/device/renew', $body, $cookies)->getStatusCode());

        $this->assertLogoutConfirmed($body, $cookies); // Already remotely revoked.
        foreach ([false, true] as $expired) {
            $login = $this->send('/api/login_check', ['email' => $user->getEmail(), 'password' => 'synthetic']);
            $data = json_decode($login->getContent(), true);
            $cookie = $login->headers->getCookies()[0];
            $cookies = [$cookie->getName() => $cookie->getValue()];
            $body = ['id' => $data['deviceSession'], 'active' => false];
            $last = time() - 3600;
            $db->update('device_session', ['last_active' => $last], ['id' => $body['id']]);
            self::assertSame(200, $this->send('/api/device/renew', $body, $cookies)->getStatusCode());
            self::assertSame($last, (int) $db->fetchOne('SELECT last_active FROM device_session WHERE id = ?', [$body['id']]));
            if ($expired) {
                $db->update('device_session', ['last_active' => time() - 72 * 3600], ['id' => $body['id']]);
                self::assertSame(401, $this->send('/api/device/renew', $body, $cookies)->getStatusCode());
            }
            $this->assertLogoutConfirmed($body, $cookies);
            self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM device_session'));
            self::assertSame(401, $this->send('/api/device/renew', $body, $cookies)->getStatusCode());
            self::assertSame(401, $this->send('/api/admin/devices', [], [], $data['token'], 'GET')->getStatusCode());
        }

        $user = $em->find(User::class, $user->getId());
        $user->setRoles(['ROLE_MANAGER']);
        $em->flush();
        $manager = $this->send('/api/login_check', ['email' => $user->getEmail(), 'password' => 'synthetic']);
        $ordinary = json_decode($manager->getContent(), true);
        self::assertArrayNotHasKey('deviceSession', $ordinary);
        self::assertSame(403, $this->send('/api/admin/devices', [], [], $ordinary['token'], 'GET')->getStatusCode());
        self::assertSame(403, $this->send('/api/admin/devices/'.$body['id'], [], [], $ordinary['token'], 'DELETE')->getStatusCode());
    }

    private function assertLogoutConfirmed(array $body, array $cookies): void
    {
        $response = $this->send('/api/device/logout', $body, $cookies);
        self::assertSame(200, $response->getStatusCode());
        self::assertTrue(json_decode($response->getContent(), true)['revoked'] ?? false);
        self::assertTrue($response->headers->getCookies()[0]->isCleared());
    }
}

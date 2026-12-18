<?php

declare(strict_types=1);

namespace App\Tests\Controller;

use App\Entity\User;
use App\Kernel;
use Lexik\Bundle\JWTAuthenticationBundle\Services\JWTTokenManagerInterface;
use PHPUnit\Framework\Attributes\IgnoreDeprecations;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\DependencyInjection\Loader\Configurator\ContainerConfigurator;
use Symfony\Component\Dotenv\Dotenv;
use Symfony\Component\HttpFoundation\Request;

final class AirbnbReviewRatingImportTest extends KernelTestCase
{
    protected static function getKernelClass(): string { return ReviewRatingTestKernel::class; }

    #[IgnoreDeprecations]
    public function testAuthenticatedImportLifecycleWithRollback(): void
    {
        if (getenv('RUN_REVIEW_RATING_LOCAL_TEST') !== '1') {
            self::markTestSkipped('Opt-in synthetic local owners2_dev integration test; all rows rolled back.');
        }
        (new Dotenv())->bootEnv(dirname(__DIR__, 2).'/.env');
        self::assertSame('dev', $_ENV['APP_ENV']);
        self::assertSame('smtp://127.0.0.1:1025', $_ENV['MAILER_DSN']);
        self::assertSame('local-disabled', $_ENV['AWS_ACCESS_KEY_ID']);
        self::assertSame('local-disabled', $_ENV['AWS_SECRET_ACCESS_KEY']);
        $url = parse_url($_ENV['DATABASE_URL']);
        self::assertSame('127.0.0.1', $url['host']);
        self::assertSame(3308, $url['port']);
        self::assertSame('/owners2_dev', $url['path']);
        self::bootKernel(['environment' => 'dev']);
        $container = self::getContainer();
        $em = $container->get('doctrine')->getManager();
        $db = $em->getConnection();
        self::assertSame('owners2_dev', $db->getDatabase());
        $db->beginTransaction();
        try {
            $tokenManager = $container->get(JWTTokenManagerInterface::class);
            $tokens = [];
            foreach (['ROLE_ADMIN', 'ROLE_MANAGER', 'ROLE_POWER_AUTOMATE'] as $role) {
                $user = (new User())->setEmail(bin2hex(random_bytes(8)).'@owners2.local')
                    ->setPassword(password_hash('synthetic-local-test-password', PASSWORD_BCRYPT, ['cost' => 4]))->setRoles([$role]);
                $em->persist($user);
                $em->flush();
                $tokens[$role] = $tokenManager->create($user);
                if ($role === 'ROLE_POWER_AUTOMATE') $integrationUser = $user;
            }
            $payload = \App\Tests\Service\AirbnbReviewRatingImporterTest::payload();
            $payload['airbnb_review_id'] = '99'.random_int(1000000000000000, 9999999999999999);
            $payload['link'] = 'https://www.airbnb.com/progress/reviews/details/'.$payload['airbnb_review_id'];
            $payload['unit_name'] = 'Synthetic_'.bin2hex(random_bytes(6));
            $request = function (?string $token, mixed $body, int $status, string $contentType = 'application/json', bool $raw = false): array {
                $server = ['CONTENT_TYPE' => $contentType, 'HTTP_ACCEPT' => 'application/json'];
                if ($token) $server['HTTP_AUTHORIZATION'] = 'Bearer '.$token;
                $response = self::$kernel->handle(Request::create('/api/airbnb-review-ratings/import', 'POST', [], [], [], $server, $raw ? $body : json_encode($body)));
                self::assertSame($status, $response->getStatusCode(), $response->getContent());
                return json_decode($response->getContent(), true, flags: JSON_THROW_ON_ERROR);
            };
            $admin = $tokens['ROLE_ADMIN'];
            $loginResponse = self::$kernel->handle(Request::create('/api/login_check', 'POST', [], [], [], [
                'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
            ], json_encode(['email' => $integrationUser->getEmail(), 'password' => 'synthetic-local-test-password'])));
            self::assertSame(200, $loginResponse->getStatusCode());
            $login = json_decode($loginResponse->getContent(), true, flags: JSON_THROW_ON_ERROR);
            self::assertContains('ROLE_POWER_AUTOMATE', $login['roles']);
            self::assertNotContains('ROLE_ADMIN', $login['roles']);
            $integration = $login['token'];
            $integrationPreview = $request($integration, $payload + ['dryRun' => true], 200);
            self::assertSame('preview', $integrationPreview['status']);
            self::assertFalse($integrationPreview['persisted']);
            foreach ([['GET', '/api/bookings'], ['GET', '/api/units'], ['POST', '/api/airbnb-import'], ['GET', '/api/service-jobs']] as [$method, $path]) {
                $denied = self::$kernel->handle(Request::create($path, $method, [], [], [], [
                    'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
                    'HTTP_AUTHORIZATION' => 'Bearer '.$integration,
                ], '{}'));
                self::assertSame(401, $denied->getStatusCode(), $denied->getContent());
            }

            $request(null, $payload, 401);
            $request($tokens['ROLE_MANAGER'], $payload, 403);
            $request($admin, '{', 400, raw: true);
            $request($admin, [], 400);
            $request($admin, $payload, 415, 'text/plain');
            $request($admin, array_replace($payload, ['check_out' => '2026-01-20']), 422);
            $before = (int) $db->fetchOne('SELECT COUNT(*) FROM reviews_airbnb_rating');
            $preview = $request($admin, $payload + ['dryRun' => true], 200);
            self::assertFalse($preview['persisted']);
            self::assertNull($preview['unit_id']);
            self::assertCount(1, $preview['warnings']);
            self::assertSame($before, (int) $db->fetchOne('SELECT COUNT(*) FROM reviews_airbnb_rating'));
            $created = $request($integration, $payload, 201);
            self::assertTrue($created['persisted']);
            self::assertNull($created['unit_id']);
            self::assertSame($payload['unit_name'], $db->fetchOne('SELECT unit_name FROM reviews_airbnb_rating WHERE id = ?', [$created['id']]));
            $retry = $request($integration, $payload, 200);
            self::assertSame('duplicate', $retry['status']);
            self::assertSame($created['id'], $retry['id']);
            $request($admin, array_replace($payload, ['rating' => 5]), 409);
            self::assertSame($before + 1, (int) $db->fetchOne('SELECT COUNT(*) FROM reviews_airbnb_rating'));
            // Add a synthetic unit only after exercising the unmatched import.
            $db->insert('unit', ['unit_name' => $payload['unit_name']]);
            $unitId = (int) $db->lastInsertId();
            $payload['airbnb_review_id'] .= '1';
            $payload['link'] .= '1';
            $preview = $request($admin, $payload + ['dryRun' => true], 200);
            self::assertSame($unitId, $preview['unit_id']);
            self::assertSame([], $preview['warnings']);
            unset($payload['guest_name']);
            $matched = $request($admin, $payload + ['dryRun' => false], 201);
            self::assertSame($unitId, $matched['unit_id']);
            self::assertNull($db->fetchOne('SELECT guest_name FROM reviews_airbnb_rating WHERE id = ?', [$matched['id']]));
            self::assertSame('duplicate', $request($admin, $payload + ['guest_name' => ' '], 200)['status']);
            $db->update('user', ['is_enabled' => 0], ['email' => $integrationUser->getEmail()]);
            $em->clear();
            $request($integration, $payload + ['dryRun' => true], 401);
        } finally {
            $db->rollBack();
            self::ensureKernelShutdown();
        }
    }
}

// Preserve the development safety configuration while enabling Symfony's test container.
class ReviewRatingTestKernel extends Kernel
{
    public function getProjectDir(): string { return dirname(__DIR__, 2); }
    public function getCacheDir(): string { return $this->getProjectDir().'/var/cache/review_rating_test'; }
    protected function configureContainer(ContainerConfigurator $container): void
    {
        parent::configureContainer($container);
        $container->extension('framework', ['test' => true]);
    }
}

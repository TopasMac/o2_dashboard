<?php

namespace App\Tests\Controller;

use App\Controller\Api\AlertStateController;
use App\Entity\User;
use App\Service\AlertStateStore;
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Security\Http\Attribute\IsGranted;

final class AlertStateControllerTest extends TestCase
{
    public static function occurrenceKeys(): array
    {
        return [
            'service payment' => ['service-payment:missing:cfe:42:2026-11'],
            'booking conflict' => ['booking-conflict:42:date_mismatch:'.str_repeat('a', 32)],
        ];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('occurrenceKeys')]
    public function testOnlyAuthenticatedActorIsUsedAcrossHostsAndReadsDoNotDismiss(string $key): void
    {
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $db->executeStatement('CREATE TABLE alert_user_state (user_id INT NOT NULL, occurrence_key VARCHAR(191) NOT NULL, read_at DATETIME, dismissed_at DATETIME, PRIMARY KEY(user_id, occurrence_key))');
        $store = new AlertStateStore($db);
        $controller = new AlertStateController();
        $actor = $this->user(1);
        $other = $this->user(2);
        $request = static fn ($body, $host = 'dashboard.owners2.com') => Request::create('https://'.$host.'/api/alert-states', 'POST', server: ['CONTENT_TYPE' => 'application/json'], content: json_encode($body));

        // Validate the complete batch before any writes, including ownership spoofing.
        foreach ([['action' => 'dismiss', 'keys' => [$key], 'userId' => 2], ['action' => 'dismiss', 'keys' => [$key, 'invalid']], ['action' => 'resolve', 'keys' => [$key]], ['action' => 'read', 'keys' => []], ['action' => 'read', 'keys' => array_fill(0, 201, $key)]] as $body) {
            self::assertSame(400, $controller->mark($request($body), $actor, $store)->getStatusCode());
            self::assertSame([], $store->forUser(1));
        }
        $controller->mark($request(['action' => 'read', 'keys' => [$key]]), $actor, $store);
        self::assertNull($store->forUser(1)[$key]['dismissedAt']);
        $controller->mark($request(['action' => 'dismiss', 'keys' => [$key]], 'dashboard.myhausin.com'), $actor, $store);
        $response = $controller->index($actor, $store);
        self::assertNotNull(json_decode($response->getContent(), true)['states'][$key]['dismissedAt']);
        self::assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
        self::assertSame([], $store->forUser($other->getId()));
        self::assertSame('{}', json_encode(json_decode($controller->index($other, $store)->getContent())->states));
    }

    public function testControllerRequiresManagerAndAnAuthenticatedUserArgument(): void
    {
        $class = new \ReflectionClass(AlertStateController::class);
        self::assertSame('ROLE_MANAGER', $class->getAttributes(IsGranted::class)[0]->newInstance()->attribute);
        foreach (['mark', 'index'] as $method) {
            $user = array_values(array_filter($class->getMethod($method)->getParameters(), static fn ($p) => $p->getName() === 'user'))[0];
            self::assertSame(User::class, $user->getType()->getName());
            self::assertFalse($user->allowsNull());
            self::assertCount(1, $user->getAttributes(\Symfony\Component\Security\Http\Attribute\CurrentUser::class));
        }
    }

    public function testSymfonyAuthorizationRejectsAnonymousClientsEmployeesAndIntegrationAccounts(): void
    {
        $storage = new \Symfony\Component\Security\Core\Authentication\Token\Storage\TokenStorage();
        $hierarchy = new \Symfony\Component\Security\Core\Role\RoleHierarchy(['ROLE_ADMIN' => ['ROLE_MANAGER']]);
        $checker = new \Symfony\Component\Security\Core\Authorization\AuthorizationChecker($storage,
            new \Symfony\Component\Security\Core\Authorization\AccessDecisionManager([
                new \Symfony\Component\Security\Core\Authorization\Voter\RoleHierarchyVoter($hierarchy),
            ]));
        $listener = new \Symfony\Component\Security\Http\EventListener\IsGrantedAttributeListener($checker);
        $kernel = $this->createMock(\Symfony\Component\HttpKernel\HttpKernelInterface::class);
        foreach ([null, 'ROLE_CLIENT', 'ROLE_EMPLOYEE', 'ROLE_POWER_AUTOMATE', 'ROLE_MANAGER', 'ROLE_ADMIN'] as $role) {
            $storage->setToken($role === null ? null : new \Symfony\Component\Security\Core\Authentication\Token\UsernamePasswordToken($this->user(1), 'api', [$role]));
            foreach (['index', 'mark'] as $method) {
                $event = new \Symfony\Component\HttpKernel\Event\ControllerArgumentsEvent($kernel, [new AlertStateController(), $method], [], Request::create('/api/alert-states'), 1);
                $denied = false;
                try {
                    $listener->onKernelControllerArguments($event);
                } catch (\Symfony\Component\Security\Core\Exception\AccessDeniedException) {
                    $denied = true;
                }
                self::assertSame(!in_array($role, ['ROLE_MANAGER', 'ROLE_ADMIN'], true), $denied, (string) $role.' '.$method);
            }
        }
    }

    private function user(int $id): User
    {
        $user = new User();
        (new \ReflectionProperty(User::class, 'id'))->setValue($user, $id);
        return $user;
    }
}

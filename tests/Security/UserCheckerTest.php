<?php

declare(strict_types=1);

namespace App\Tests\Security;

use App\Entity\User;
use App\Security\UserChecker;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\RequestStack;
use Symfony\Component\Security\Core\Exception\CustomUserMessageAccountStatusException;
use Symfony\Component\Security\Core\Exception\DisabledException;

final class UserCheckerTest extends TestCase
{
    private function checker(?string $path, string $method = 'POST', ?string $route = null): UserChecker
    {
        $stack = new RequestStack();
        if ($path !== null) {
            $request = Request::create($path, $method);
            $request->attributes->set('_route', $route);
            $stack->push($request);
        }
        return new UserChecker($stack);
    }

    public function testIntegrationCanOnlyAuthenticateForLoginAndApprovedImports(): void
    {
        $user = (new User())->setRoles(['ROLE_POWER_AUTOMATE']);
        foreach ([['/api/login_check', 'api_login_check'], ['/api/airbnb-reservations/import', 'api_airbnb_reservations_import'], ['/api/airbnb-review-ratings/import', 'api_airbnb_review_ratings_import'], ['/api/notifications/import', 'api_notifications_import']] as [$path, $route]) {
            $this->checker($path, route: $route)->checkPreAuth($user);
        }
        self::assertNotContains('ROLE_ADMIN', $user->getRoles());
        self::assertNotContains('ROLE_MANAGER', $user->getRoles());
    }

    public function testIntegrationIsDeniedOtherRoutesEvenWithAccidentalAdminRole(): void
    {
        $user = (new User())->setRoles(['ROLE_POWER_AUTOMATE', 'ROLE_ADMIN']);
        foreach ([['/api/airbnb-reservations/import', 'GET', 'api_airbnb_reservations_import'], ['/api/airbnb-reservations/import', 'POST', 'other'], ['/api/bookings', 'GET', 'bookings'], ['/api/airbnb-import', 'POST', 'airbnb_import'], ['/api/units', 'GET', 'units'], ['/api/airbnb-review-ratings/import', 'GET', 'api_airbnb_review_ratings_import'], ['/api/login_check/extra', 'POST', 'other'], ['/api/login_check', 'POST', 'other'], [null, 'POST', null]] as [$path, $method, $route]) {
            try {
                $this->checker($path, $method, $route)->checkPreAuth($user);
                self::fail('Integration access should be denied.');
            } catch (CustomUserMessageAccountStatusException) {
                self::assertTrue(true);
            }
        }
    }

    public function testNormalAccountsKeepExistingAccessAndDisabledAccountsRemainBlocked(): void
    {
        $checker = $this->checker('/api/bookings', 'GET', 'bookings');
        foreach (['ROLE_ADMIN', 'ROLE_MANAGER', 'ROLE_EMPLOYEE', 'ROLE_CLIENT'] as $role) {
            $checker->checkPreAuth((new User())->setRoles([$role]));
        }
        $this->expectException(DisabledException::class);
        $checker->checkPreAuth((new User())->setRoles(['ROLE_POWER_AUTOMATE'])->setIsEnabled(false));
    }

    public function testNotificationHistoryAndStateAreNeverAvailableToIntegrationAccounts(): void
    {
        $user = (new User())->setRoles(['ROLE_POWER_AUTOMATE', 'ROLE_ADMIN']);
        foreach ([['/api/notifications', 'GET', 'api_notifications_list'], ['/api/notifications/state', 'POST', 'api_notifications_state'], ['/api/notifications/import', 'GET', 'api_notifications_import'], ['/api/notifications/import/extra', 'POST', 'api_notifications_import'], ['/api/notifications/import', 'POST', 'other']] as [$path, $method, $route]) {
            try {
                $this->checker($path, $method, $route)->checkPreAuth($user);
                self::fail('Notification access must be denied.');
            } catch (CustomUserMessageAccountStatusException) {
                self::assertTrue(true);
            }
        }
    }
}

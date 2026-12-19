<?php

namespace App\Security;

use Symfony\Component\Security\Core\User\UserCheckerInterface;
use Symfony\Component\Security\Core\User\UserInterface;
use Symfony\Component\Security\Core\Exception\DisabledException;
use App\Entity\User;
use Symfony\Component\HttpFoundation\RequestStack;
use Symfony\Component\Security\Core\Exception\CustomUserMessageAccountStatusException;

class UserChecker implements UserCheckerInterface
{
    public function __construct(private readonly RequestStack $requestStack) {}

    public function checkPreAuth(UserInterface $user): void
    {
        if (!$user instanceof User) {
            return;
        }

        if (method_exists($user, 'isEnabled') && !$user->isEnabled()) {
            $ex = new DisabledException('Account disabled');
            $ex->setUser($user);
            throw $ex;
        }

        // These credentials must not inherit the generic authenticated API access.
        // Check both route and method before any controller can execute.
        if (in_array('ROLE_POWER_AUTOMATE', $user->getRoles(), true)) {
            $request = $this->requestStack->getCurrentRequest();
            $allowedRoutes = [
                'api_login_check' => '/api/login_check',
                'api_airbnb_review_ratings_import' => '/api/airbnb-review-ratings/import',
                'api_airbnb_reservations_import' => '/api/airbnb-reservations/import',
                'api_notifications_import' => '/api/notifications/import',
            ];
            $route = $request?->attributes->get('_route');
            if (!$request || !$request->isMethod('POST') || !isset($allowedRoutes[$route ?? ''])
                || $request->getPathInfo() !== $allowedRoutes[$route]) {
                throw new CustomUserMessageAccountStatusException('Integration account is restricted to approved import endpoints.');
            }
        }
    }

    public function checkPostAuth(UserInterface $user): void
    {
        // Not used but required by interface
    }
}

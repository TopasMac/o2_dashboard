<?php

namespace App\Tests\Controller;

use App\EventListener\ApiExceptionListener;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\HttpKernelInterface;
use Symfony\Component\Security\Core\Exception\AccessDeniedException;

final class NotificationExceptionTest extends TestCase
{
    public function testNewRoutesPreserveSymfonyStatusAndLegacyHandlingIsUnchanged(): void
    {
        foreach (['api_notifications_import', 'api_notifications_list', 'api_notifications_state', 'legacy_api_route'] as $route) {
            $request = Request::create('/api/notifications'); $request->attributes->set('_route', $route);
            $event = new ExceptionEvent($this->createMock(HttpKernelInterface::class), $request, HttpKernelInterface::MAIN_REQUEST, new AccessDeniedException());
            (new ApiExceptionListener())->onKernelException($event);
            self::assertSame($route === 'legacy_api_route', $event->hasResponse());
        }
    }
}

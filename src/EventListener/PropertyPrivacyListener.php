<?php

namespace App\EventListener;

use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpKernel\Event\ResponseEvent;

final class PropertyPrivacyListener
{
    public static function supports(string $path): bool
    {
        return preg_match('~^/api/(?:admin/(?:units|property-photos|condo-details)|unit-details|unit-list|condos-list|condos|condo_contacts|unit_medias?)(?:[./]|$)~', $path)
            || preg_match('~^/api/units(?:/[0-9]+(?:/media(?:/order)?)?)?(?:[./]?$|\.[^/]+$)~', $path);
    }

    #[AsEventListener(priority: -100)]
    public function onResponse(ResponseEvent $event): void
    {
        if (!self::supports($event->getRequest()->getPathInfo())) {
            return;
        }
        $response = $event->getResponse();
        $response->setPrivate();
        $response->headers->addCacheControlDirective('no-store');
    }
}

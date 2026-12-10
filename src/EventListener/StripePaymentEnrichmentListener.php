<?php

declare(strict_types=1);

namespace App\EventListener;

use App\Service\StripePaymentEnrichment;
use Psr\Log\LoggerInterface;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpKernel\Event\TerminateEvent;

#[AsEventListener(event: 'kernel.terminate')]
final class StripePaymentEnrichmentListener
{
    public function __construct(private StripePaymentEnrichment $worker, private LoggerInterface $logger) {}

    public function __invoke(TerminateEvent $event): void
    {
        if (!$event->isMainRequest() || !$event->getResponse()->isSuccessful()) return;
        $route = $event->getRequest()->attributes->get('_route');
        if (!in_array($route, ['stripe_payment_webhook', 'api_notifications_list'], true)) return;
        try {
            $this->worker->processOne(time());
        } catch (\Throwable) {
            $this->logger->warning('Stripe notification enrichment deferred.');
        }
    }
}

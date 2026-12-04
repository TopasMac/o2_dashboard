<?php
namespace App\EventListener;

use App\Service\CompletionNotificationDispatcher;
use Psr\Log\LoggerInterface;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpKernel\Event\TerminateEvent;

#[AsEventListener(event: 'kernel.terminate')]
final class CompletionNotificationTerminateListener
{
    public function __construct(private CompletionNotificationDispatcher $dispatcher, private LoggerInterface $logger) {}
    public function __invoke(TerminateEvent $event): void
    {
        if (!$event->isMainRequest() || $event->getResponse()->getStatusCode() >= 400) return;
        try { $this->dispatcher->dispatch(1); }
        catch (\Throwable) { $this->logger->warning('Completion delivery worker unavailable; use retry command.'); }
    }
}

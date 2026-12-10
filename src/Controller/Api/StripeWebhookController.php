<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Service\NotificationStore;
use Stripe\Exception\{SignatureVerificationException, UnexpectedValueException};
use Stripe\Webhook;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\{Request, Response};
use Symfony\Component\Routing\Attribute\Route;

final class StripeWebhookController
{
    public function __construct(
        private readonly NotificationStore $store,
        #[Autowire('%env(STRIPE_WEBHOOK_SECRET)%')] private readonly string $secret,
        #[Autowire('%env(int:DASHBOARD_NOTIFICATION_ADMIN_USER_ID)%')] private readonly int $recipientId,
    ) {}

    #[Route('/api/webhooks/stripe', name: 'stripe_payment_webhook', host: 'dashboard.myhausin.com', methods: ['POST'])]
    public function __invoke(Request $request): Response
    {
        if ($this->secret === '') {
            return new Response('', 503);
        }
        try {
            $event = Webhook::constructEvent($request->getContent(), $request->headers->get('Stripe-Signature', ''), $this->secret);
        } catch (SignatureVerificationException|UnexpectedValueException $error) {
            return new Response('', 400);
        }
        if ($event->type !== 'payment_intent.succeeded') {
            return new Response('', 204);
        }

        $payment = $event->data->object;
        if ($payment->object !== 'payment_intent' || $payment->status !== 'succeeded'
            || !preg_match('/^pi_[a-zA-Z0-9]{1,125}$/D', $payment->id ?? '')
            || !is_int($payment->amount_received) || $payment->amount_received <= 0
            || !preg_match('/^[a-z]{3}$/D', $payment->currency ?? '')
            || !is_int($event->created) || !is_bool($event->livemode)) {
            return new Response('', 400);
        }

        // Stripe charge units include zero-decimal and three-decimal exceptions.
        $digits = match ($payment->currency) {
            'bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'vnd', 'vuv', 'xaf', 'xof', 'xpf' => 0,
            'bhd', 'jod', 'kwd', 'omr', 'tnd' => 3,
            default => 2,
        };
        $formatted = strtoupper($payment->currency).' '.number_format($payment->amount_received / (10 ** $digits), $digits);
        [$status] = $this->store->import([
            'source' => 'stripe', 'notification_type' => 'payment_received', 'external_id' => $payment->id,
            'amount_received' => $payment->amount_received, 'currency' => $payment->currency, 'formatted_amount' => $formatted,
            'description' => trim($payment->description ?? ''),
            'received_at' => gmdate(DATE_ATOM, $event->created),
            'action_url' => 'https://dashboard.stripe.com/'.($event->livemode ? '' : 'test/').'payments/'.$payment->id,
        ], $this->recipientId);
        return new Response('', $status);
    }
}

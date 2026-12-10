<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Controller\Api\StripeWebhookController;
use App\Service\{NotificationClock, NotificationStore};
use App\Tests\Support\NotificationDatabase;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;

final class StripeWebhookTest extends TestCase
{
    private const SECRET = 'synthetic-signing-key';
    private NotificationStore $store;

    protected function setUp(): void
    {
        $this->store = new NotificationStore(NotificationDatabase::create(), new NotificationClock());
    }

    private function deliver(string $id = 'pi_first', string $type = 'payment_intent.succeeded',
        string $key = self::SECRET, int $age = 0, int $recipient = 1, ?string $description = 'Round trip Playa'): int
    {
        $body = json_encode(['id' => 'evt_fixture', 'object' => 'event', 'created' => 1800000000,
            'type' => $type, 'livemode' => false, 'data' => ['object' => ['object' => 'payment_intent',
                'id' => $id, 'amount_received' => 260000, 'currency' => 'mxn', 'status' => 'succeeded',
                'description' => $description]]], JSON_THROW_ON_ERROR);
        $timestamp = time() - $age;
        $signature = hash_hmac('sha256', $timestamp.'.'.$body, $key);
        $request = Request::create('/api/webhooks/stripe', 'POST', server: [
            'HTTP_STRIPE_SIGNATURE' => "t=$timestamp,v1=$signature"], content: $body);
        return (new StripeWebhookController($this->store, self::SECRET, $recipient))($request)->getStatusCode();
    }

    public function testSuccessfulPaymentsAndRetries(): void
    {
        self::assertSame(201, $this->deliver());
        self::assertSame(200, $this->deliver());
        self::assertSame(200, $this->deliver(description: 'Updated description'));
        self::assertSame(201, $this->deliver('pi_second', description: null));
        $items = $this->store->inbox(1, 'active', 1, 25)['items'];
        self::assertCount(2, $items);
        self::assertSame('Payment received · MXN 2,600.00', $items[1]['title']);
        self::assertSame('Round trip Playa', $items[1]['message']);
        self::assertSame('https://dashboard.stripe.com/test/payments/pi_first', $items[1]['action_url']);
    }

    public function testRejectedIgnoredAndRetryableEvents(): void
    {
        self::assertSame(400, $this->deliver(key: 'wrong'));
        self::assertSame(400, $this->deliver(age: 600));
        self::assertSame(204, $this->deliver(type: 'payment_intent.processing'));
        self::assertSame(503, $this->deliver(recipient: 3));
        self::assertSame(0, $this->store->inbox(1, 'active', 1, 25)['total']);
    }
}

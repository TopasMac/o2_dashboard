<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Service\{NotificationClock, NotificationStore, StripePaymentEnrichment};
use App\Tests\Support\NotificationDatabase;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;

final class StripePaymentEnrichmentTest extends TestCase
{
    public function testTransientProductFailurePreservesZeroNetInAnotherCurrency(): void
    {
        $db = NotificationDatabase::create();
        $store = new NotificationStore($db, new NotificationClock());
        $store->import(['source' => 'stripe', 'notification_type' => 'payment_received', 'external_id' => 'pi_other',
            'charge_id' => 'ch_other', 'formatted_amount' => 'MXN 100.00', 'currency' => 'mxn',
            'received_at' => '2026-12-10T01:02:03Z', 'description' => 'Deposit',
            'action_url' => 'https://dashboard.stripe.com/test/payments/pi_other'], 1);
        $client = new MockHttpClient([
            new MockResponse('{}', ['http_code' => 503]),
            new MockResponse('{"data":[{"source":"ch_other","type":"charge","net":0,"currency":"jpy"}]}'),
            new MockResponse('{"data":[]}'),
        ]);
        (new StripePaymentEnrichment($db, $client, ''))->processOne(1000);
        (new StripePaymentEnrichment($db, $client, 'rk_live_fixture'))->processOne(1000);
        self::assertSame(0, $client->getRequestsCount());
        $worker = new StripePaymentEnrichment($db, $client, 'rk_test_fixture');
        $worker->processOne(1000);
        $partial = $store->inbox(1, 'active', 1, 25)['items'][0]['payload'];
        self::assertSame('JPY 0', $partial['formatted_net']);
        self::assertArrayNotHasKey('stripe_complete', $partial);
        $worker->processOne(1100);
        $complete = $store->inbox(1, 'active', 1, 25)['items'][0]['payload'];
        self::assertTrue($complete['stripe_complete']);
        self::assertNull($complete['product_name']);
        self::assertSame('JPY 0', $complete['formatted_net']);
        self::assertSame(3, $client->getRequestsCount());
    }

    public function testPendingFeeThenUpdatesSameArchivedReadAlert(): void
    {
        $db = NotificationDatabase::create();
        $store = new NotificationStore($db, new NotificationClock());
        [$status, $result] = $store->import(['source' => 'stripe', 'notification_type' => 'payment_received',
            'external_id' => 'pi_fixture', 'received_at' => '2026-12-10T00:00:00Z', 'description' => '',
            'amount_received' => 280000, 'currency' => 'mxn', 'formatted_amount' => 'MXN 2,800.00',
            'action_url' => 'https://dashboard.stripe.com/test/payments/pi_fixture'], 1);
        self::assertSame(201, $status);
        $store->mark(1, [$result['id']], 'read');
        $store->mark(1, [$result['id']], 'archive');
        $state = $db->fetchAllAssociative('SELECT * FROM notification_user_state');
        $balanceCalls = 0;
        $client = new MockHttpClient(function ($method, $url) use (&$balanceCalls) {
            self::assertSame('GET', $method);
            parse_str(parse_url($url, PHP_URL_QUERY) ?: '', $query);
            $data = match (parse_url($url, PHP_URL_PATH)) {
                '/v1/checkout/sessions' => (function () use ($query) {
                    self::assertSame('pi_fixture', $query['payment_intent']);
                    return ['data' => [['id' => 'cs_fixture']]];
                })(),
                '/v1/checkout/sessions/cs_fixture/line_items' => ['data' => [['price' => ['product' =>
                    ['name' => 'Shuttle Steven', 'description' => '2 Airport - Playa Shuttle Services']]]]],
                '/v1/payment_intents/pi_fixture' => ['latest_charge' => 'ch_fixture'],
                '/v1/balance_transactions' => (function () use (&$balanceCalls, $query) {
                    self::assertSame('ch_fixture', $query['source']);
                    return ['data' => ++$balanceCalls === 1 ? [] : [['type' => 'charge', 'source' => 'ch_fixture',
                        'net' => 265000, 'currency' => 'mxn']]];
                })(),
            };
            return new MockResponse(json_encode($data, JSON_THROW_ON_ERROR));
        });
        $worker = new StripePaymentEnrichment($db, $client, 'rk_test_fixture');
        $worker->processOne(1000);
        $row = $store->inbox(1, 'archived', 1, 25)['items'][0];
        self::assertSame('Shuttle Steven', $row['payload']['product_name']);
        self::assertSame('2 Airport - Playa Shuttle Services', $row['payload']['product_description']);
        self::assertArrayNotHasKey('net_amount', $row['payload']);
        $worker->processOne(1001);
        self::assertSame(1, $balanceCalls);
        $worker->processOne(2000);
        $worker->processOne(3000);
        $updated = $store->inbox(1, 'archived', 1, 25)['items'][0];
        self::assertSame($row['id'], $updated['id']);
        self::assertSame(265000, $updated['payload']['net_amount']);
        self::assertSame('MXN 2,650.00', $updated['payload']['formatted_net']);
        self::assertSame($state, $db->fetchAllAssociative('SELECT * FROM notification_user_state'));
        self::assertSame(2, $balanceCalls);
    }
}

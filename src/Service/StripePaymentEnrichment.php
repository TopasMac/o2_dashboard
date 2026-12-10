<?php

declare(strict_types=1);

namespace App\Service;

use Doctrine\DBAL\Connection;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Contracts\HttpClient\{Exception\ExceptionInterface, HttpClientInterface};

final class StripePaymentEnrichment
{
    public function __construct(
        private readonly Connection $db,
        private readonly HttpClientInterface $http,
        #[Autowire('%env(STRIPE_READ_ONLY_API_KEY)%')] private readonly string $key,
    ) {}

    public function processOne(int $now): void
    {
        if ($this->key === '') return;
        $live = str_starts_with($this->key, 'rk_live_') || str_starts_with($this->key, 'sk_live_');
        $nextAttempt = "COALESCE(JSON_EXTRACT(payload, '$.stripe_retry_at'), 0)";
        $lease = $now + 120;
        // Reserve one due row in a short transaction. Never hold a DB lock over a network call.
        $job = $this->db->transactional(function () use ($live, $now, $nextAttempt, $lease) {
            $lock = $this->db->getDatabasePlatform()->getName() === 'mysql' ? ' FOR UPDATE SKIP LOCKED' : '';
            $row = $this->db->fetchAssociative("SELECT id, payload FROM notification
                WHERE source = 'stripe' AND notification_type = 'payment_received' AND action_url LIKE ?
                AND JSON_EXTRACT(payload, '$.stripe_complete') IS NULL
                AND $nextAttempt <= CAST(? AS SIGNED)
                ORDER BY $nextAttempt, id LIMIT 1".$lock, [
                    'https://dashboard.stripe.com/'.($live ? '' : 'test/').'payments/%', $now,
                ]);
            if (!$row) return null;
            $payload = json_decode($row['payload'], true, flags: JSON_THROW_ON_ERROR);
            $payload['stripe_retry_at'] = $lease;
            $this->db->update('notification', ['payload' => json_encode($payload, JSON_THROW_ON_ERROR)], ['id' => $row['id']]);
            return [$row['id'], $payload];
        });
        if ($job === null) return;
        [$id, $payload] = $job;

        // Preserve independently available product and financial information across retries.
        try {
            if (!array_key_exists('product_name', $payload)) {
                $payload += $this->productDetails($payload['external_id']);
            }
        } catch (ExceptionInterface) {
            // Leave the product lookup pending.
        }
        try {
            if (!isset($payload['net_amount'])) {
                $payload['charge_id'] ??= $this->get('payment_intents/'.$payload['external_id'])['latest_charge'] ?? null;
                if (is_string($payload['charge_id'])) {
                    $payload += $this->netDetails($payload['charge_id']);
                }
            }
        } catch (ExceptionInterface) {
            // A temporary Stripe failure must not discard the product details.
        }

        if (array_key_exists('product_name', $payload) && isset($payload['net_amount'])) {
            $payload['stripe_complete'] = true;
            unset($payload['stripe_retry_at'], $payload['stripe_retry_delay']);
        } else {
            $delay = min(3600, 2 * ($payload['stripe_retry_delay'] ?? 30));
            $payload['stripe_retry_delay'] = $delay;
            $payload['stripe_retry_at'] = $now + $delay;
        }
        // An expired lease must never overwrite a newer worker's result.
        $this->db->executeStatement("UPDATE notification SET payload = ? WHERE id = ? AND
            JSON_EXTRACT(payload, '$.stripe_retry_at') = CAST(? AS SIGNED)",
            [json_encode($payload, JSON_THROW_ON_ERROR), $id, $lease]);
    }

    private function productDetails(string $paymentId): array
    {
        $sessions = $this->get('checkout/sessions', ['payment_intent' => $paymentId, 'limit' => 1]);
        $session = $sessions['data'][0]['id'] ?? null;
        if (!$session) return ['product_name' => null, 'product_description' => null];

        $lines = $this->get('checkout/sessions/'.rawurlencode($session).'/line_items',
            ['expand' => ['data.price.product'], 'limit' => 2]);
        $first = $lines['data'][0] ?? [];
        $product = $first['price']['product'] ?? [];
        $name = $product['name'] ?? $first['description'] ?? null;
        if ($name && isset($lines['data'][1])) $name .= ' + more';
        return ['product_name' => $name, 'product_description' => $product['description'] ?? null];
    }

    private function netDetails(string $charge): array
    {
        $transactions = $this->get('balance_transactions', ['source' => $charge]);
        foreach ($transactions['data'] as $transaction) {
            if (($transaction['source'] ?? null) === $charge && in_array($transaction['type'], ['charge', 'payment'], true)
                && is_int($transaction['net']) && is_string($transaction['currency'])) {
                return ['net_amount' => $transaction['net'], 'net_currency' => $transaction['currency'],
                    'formatted_net' => StripeAmount::format($transaction['net'], $transaction['currency'])];
            }
        }
        return [];
    }

    private function get(string $path, array $query = []): array
    {
        return $this->http->request('GET', 'https://api.stripe.com/v1/'.$path, [
            'auth_bearer' => $this->key, 'query' => $query, 'max_redirects' => 0, 'max_duration' => 5,
            'headers' => ['Stripe-Version' => '2024-04-10'],
        ])->toArray();
    }
}

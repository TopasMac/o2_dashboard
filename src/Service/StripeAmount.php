<?php

declare(strict_types=1);

namespace App\Service;

final class StripeAmount
{
    public static function format(int $amount, string $currency): string
    {
        // Stripe charge units include zero-decimal and three-decimal exceptions.
        $digits = match ($currency) {
            'bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'vnd', 'vuv', 'xaf', 'xof', 'xpf' => 0,
            'bhd', 'jod', 'kwd', 'omr', 'tnd' => 3,
            default => 2,
        };
        return strtoupper($currency).' '.number_format($amount / (10 ** $digits), $digits);
    }
}

<?php

namespace App\Service;

use App\Entity\HKTransactions;

final class ServiceJobBilling
{
    public static function costCentre(?string $city, string $target): string
    {
        if (!in_array($target, HKTransactions::ALLOCATION_TARGETS, true)) {
            throw new \InvalidArgumentException('Choose a valid allocation target.');
        }
        $suffix = match (strtolower(trim((string) $city))) {
            'playa', 'playa del carmen' => 'Playa',
            'tulum' => 'Tulum',
            default => 'General',
        };
        return ($target === HKTransactions::ALLOC_OWNERS2 ? 'Owners2_' : 'HK_').$suffix;
    }
}

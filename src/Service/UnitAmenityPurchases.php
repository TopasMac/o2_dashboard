<?php

declare(strict_types=1);

namespace App\Service;

final class UnitAmenityPurchases
{
    // The fitted sheet identifies its set. Pillowcases are included but never select a size.
    public const SHEETS = [
        86 => ['size'=>'King', 'flat'=>90],
        87 => ['size'=>'Queen', 'flat'=>91],
        88 => ['size'=>'Double', 'flat'=>92],
        89 => ['size'=>'Single', 'flat'=>93],
    ];
    public const TOWELS = [136=>1, 138=>1];
    public const PILLOWCASE = 85;

    /** @param array<int,string> $activeItems Procurement by active catalog item ID. */
    public static function allowsStandardAdjustment(array $activeItems, int $id, string $unit): bool
    {
        if (!isset($activeItems[$id])) {
            return false;
        }
        $sheet = self::SHEETS[$id] ?? null;
        $towel = array_key_first(self::TOWELS);
        if ($unit === 'set') {
            if (!$sheet && $id !== $towel) {
                return false;
            }
            $components = $sheet ? [$id, $sheet['flat']] : array_keys(self::TOWELS);
            foreach ($components as $component) {
                if (($activeItems[$component] ?? null) === 'standard') {
                    return true;
                }
            }
            return false;
        }

        return $unit === 'each' && $activeItems[$id] === 'standard'
            && !$sheet && !isset(self::TOWELS[$id]) && $id !== self::PILLOWCASE
            && !in_array($id, array_column(self::SHEETS, 'flat'), true);
    }
}

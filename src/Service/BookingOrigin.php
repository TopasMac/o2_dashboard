<?php

declare(strict_types=1);

namespace App\Service;

/** Only explicit source dates survive during creation. Reloads and fallback dates have no evidence. */
final class BookingOrigin
{
    private static ?\WeakMap $dates = null;

    public static function record(object $record, mixed $value): void
    {
        if (!is_string($value)) return;
        if (!preg_match('/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))?$/D',$value)) return;
        try {
            $date = new \DateTimeImmutable($value,new \DateTimeZone('America/Cancun'));
            if (\DateTimeImmutable::getLastErrors()) return;
            self::$dates ??= new \WeakMap();
            self::$dates[$record] = $date->getTimestamp();
        } catch (\Exception) {
            // Ambiguous or invalid input stays manual.
        }
    }

    public static function copy(object $record, object $booking): void
    {
        if (isset(self::$dates[$record])) self::$dates[$booking] = self::$dates[$record];
    }

    public static function timestamp(object $booking): ?int
    {
        return self::$dates[$booking] ?? null;
    }
}

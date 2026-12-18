<?php

declare(strict_types=1);

namespace App\Service;

final class AirbnbReviewUnitName
{
    /** Apply the confirmed spelling only for lookup. Preserve the original name on the review. */
    public static function forLookup(string $submitted): string
    {
        return $submitted === 'Amira_C211A' ? 'Amira_A211C' : $submitted;
    }
}

<?php

namespace App\Service\ICal;

use App\Entity\Unit;
use Doctrine\ORM\QueryBuilder;

final class IcalUnitPolicy
{
    // Calendar sync requires an explicit opt-in, independently of email ingestion.
    public const ELIGIBLE = "icalUnit.privateIcalEnabled = true AND (icalUnit.status IS NULL OR LOWER(TRIM(icalUnit.status)) <> 'inactive')";

    public static function isInactive(Unit $unit): bool
    {
        return strtolower(trim((string) $unit->getStatus())) === 'inactive';
    }

    public static function filterBookings(QueryBuilder $query): void
    {
        $query->leftJoin(Unit::class, 'icalUnit', 'WITH', 'icalUnit.id = b.unitId')
            ->andWhere(self::ELIGIBLE);
    }
}

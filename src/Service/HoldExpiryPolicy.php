<?php

declare(strict_types=1);

namespace App\Service;

use App\Entity\AllBookings;

/** An expired, unconfirmed Hold cannot carry booking income or costs. */
final class HoldExpiryPolicy
{
    public static function expireIfDue(AllBookings $booking, ?\DateTimeImmutable $now = null): bool
    {
        $status = strtolower(trim((string) $booking->getStatus()));
        $isHold = strtolower(trim((string) $booking->getGuestType())) === 'hold' || $status === 'hold';
        if (!$isHold || in_array($status, ['cancelled', 'canceled'], true) || $booking->getConfirmedAt() !== null) return false;
        $now ??= new \DateTimeImmutable('now', new \DateTimeZone('America/Cancun'));
        $expires = $booking->getHoldExpiresAt();
        if ($status !== 'expired' && ($expires === null || $expires > $now)) return false;

        $booking->setStatus('Expired')
            ->setPayout(0)->setCleaningFee(0)->setTaxAmount(0)->setNetPayout(0)
            ->setCommissionBase(0)->setCommissionValue(0)->setClientIncome(0)
            ->setO2Total(0)->setRoomFee(0);
        return true;
    }
}

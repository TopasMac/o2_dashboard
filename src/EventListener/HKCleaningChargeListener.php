<?php

namespace App\EventListener;

use App\Entity\HKCleanings;
use Doctrine\Bundle\DoctrineBundle\Attribute\AsEntityListener;
use Doctrine\Persistence\Event\LifecycleEventArgs;
use Doctrine\ORM\Events;

#[AsEntityListener(event: Events::postPersist, method: 'freezeCharge', entity: HKCleanings::class)]
#[AsEntityListener(event: Events::postUpdate, method: 'freezeCharge', entity: HKCleanings::class)]
final class HKCleaningChargeListener
{
    public function freezeCharge(HKCleanings $cleaning, LifecycleEventArgs $event): void
    {
        if ($cleaning->getFrozenCharge() !== null || $cleaning->getStatus() === HKCleanings::STATUS_CANCELLED
            || ($cleaning->getStatus() !== HKCleanings::STATUS_DONE && $cleaning->getReportStatus() !== HKCleanings::REPORT_STATUS_REPORTED)) {
            return;
        }

        $db = $event->getObjectManager()->getConnection();
        // Read the persisted fees inside the same flush transaction. The NULL guard
        // keeps an earlier snapshot authoritative even for a stale entity.
        $db->executeStatement(<<<'SQL'
            UPDATE hk_cleanings h
            JOIN unit u ON u.id = h.unit_id
            LEFT JOIN all_bookings b ON b.id = h.booking_id
            SET h.frozen_charge = CASE
                WHEN h.cleaning_type = 'owner' AND LOWER(TRIM(b.guest_type)) = 'owner' AND h.bill_to = 'CLIENT'
                    THEN COALESCE(h.o2_collected_fee, 0)
                WHEN h.cleaning_type = 'checkout'
                    THEN COALESCE(b.cleaning_fee, h.o2_collected_fee, u.cleaning_fee, 0)
                ELSE COALESCE(h.o2_collected_fee, u.cleaning_fee, 0)
            END, h.frozen_expected_cost = CASE WHEN u.status = 'Active' THEN (
                SELECT r.amount FROM hk_unit_cleaning_rate r
                WHERE r.unit_id = u.id
                  AND (r.effective_from IS NULL OR r.effective_from <= DATE_FORMAT(h.checkout_date, '%Y-%m-01'))
                  AND (r.effective_to IS NULL OR r.effective_to >= DATE_FORMAT(h.checkout_date, '%Y-%m-01'))
                ORDER BY r.effective_from DESC, r.id DESC LIMIT 1
            ) END
            WHERE h.id = ? AND h.frozen_charge IS NULL
              AND COALESCE(NULLIF(u.city, ''), h.city) IN ('Playa del Carmen', 'Tulum')
              AND h.status <> 'cancelled' AND (h.status = 'done' OR h.report_status = 'reported')
            SQL, [$cleaning->getId()]);
        $snapshot = $db->fetchAssociative('SELECT frozen_charge, frozen_expected_cost FROM hk_cleanings WHERE id = ?', [$cleaning->getId()]);
        if ($snapshot && $snapshot['frozen_charge'] !== null) {
            $cleaning->rememberFrozenCharge((string) $snapshot['frozen_charge'], $snapshot['frozen_expected_cost']);
        }
    }
}

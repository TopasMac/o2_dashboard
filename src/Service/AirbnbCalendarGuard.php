<?php

declare(strict_types=1);

namespace App\Service;

use App\Entity\AllBookings;
use App\Entity\IcalEvent;
use App\Entity\Unit;
use Doctrine\DBAL\LockMode;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\Query;

class AirbnbCalendarGuard
{
    public function __construct(private EntityManagerInterface $em) {}

    /** @return list<AllBookings> */
    public function bookings(string $code, bool $lock): array
    {
        $query = $this->em->createQueryBuilder()->select('b')->from(AllBookings::class, 'b')
            ->where('b.confirmationCode = :code OR b.reservationCode = :code')
            ->setParameter('code', $code)->setMaxResults(2)->getQuery();
        if ($lock) {
            $query->setLockMode(LockMode::PESSIMISTIC_WRITE);
        }

        return $query->setHint(Query::HINT_REFRESH, true)->getResult();
    }

    public function isPlaceholder(AllBookings $booking): bool
    {
        // Recognize incomplete rows even when a later sync changed their provenance.
        return strcasecmp(trim((string) $booking->getGuestName()), 'Missing email') === 0;
    }

    public function eligibleEvent(
        AllBookings $booking, Unit $unit, string $code, string $in, string $out, bool $lock,
    ): ?IcalEvent {
        if (!$this->isPlaceholder($booking)
            || strcasecmp(trim((string) $booking->getLastUpdatedVia()), 'ical-create') !== 0
            || $booking->getSource() !== 'Airbnb'
            || $booking->getUnitId() !== $unit->getId()
            || $booking->getPaid() || $booking->getPayout() !== 0.0 || $booking->getConfirmationCode() !== $code
            || ($booking->getReservationCode() !== null && $booking->getReservationCode() !== '' && $booking->getReservationCode() !== $code)
            || $booking->getCheckIn()?->format('Y-m-d') !== $in || $booking->getCheckOut()?->format('Y-m-d') !== $out
            || !in_array(strtolower(trim((string) $booking->getStatus())), ['upcoming', 'ongoing', 'needs_details'], true)
            || !in_array(strtolower(trim((string) $booking->getDateSyncStatus())), ['matched', 'missing_booking'], true)) {
            return null;
        }

        // Reject ambiguity before checking dates. Never pick a candidate by overlap.
        $query = $this->em->createQueryBuilder()->select('e')->from(IcalEvent::class, 'e')
            ->where('e.unit = :unit AND e.reservationCode = :code')
            ->setParameter('unit', $unit)->setParameter('code', $code)
            ->setMaxResults(2)->getQuery();
        if ($lock) {
            $query->setLockMode(LockMode::PESSIMISTIC_WRITE);
        }
        $events = $query->setHint(Query::HINT_REFRESH, true)->getResult();
        if (count($events) !== 1) {
            return null;
        }
        $event = $events[0];
        $linked = $booking->getIcalEvent();
        if (($linked && $linked->getId() !== $event->getId())
            || $event->getReservationCode() !== $code
            || strtolower((string) $event->getEventType()) !== 'reservation' || $event->isBlock()
            || in_array(strtolower(trim((string) $event->getStatus())), ['cancelled', 'canceled'], true)
            || $event->getDtstart()->format('Y-m-d') !== $in
            || $event->getDtend()->format('Y-m-d') !== $out) {
            return null;
        }

        // A replacement must be unclaimed. A linked event must belong only to this booking.
        $owners = $this->em->createQueryBuilder()->select('b.id')->from(AllBookings::class, 'b')
            ->where('b.icalEvent = :event')->setParameter('event', $event)
            ->setMaxResults(2)->getQuery();
        if ($lock) {
            $owners->setLockMode(LockMode::PESSIMISTIC_WRITE);
        }
        $ids = array_map('intval', $owners->getSingleColumnResult());

        return $ids === ($linked ? [$booking->getId()] : []) ? $event : null;
    }
}

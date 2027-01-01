<?php

declare(strict_types=1);

namespace App\EventListener;

use App\Entity\AllBookings;
use App\Service\NotificationStore;
use App\Service\XifraMail;
use Doctrine\Bundle\DoctrineBundle\Attribute\AsDoctrineListener;
use Doctrine\ORM\Event\{PostPersistEventArgs, PostUpdateEventArgs};
use Doctrine\ORM\Events;
use Psr\Log\LoggerInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

// Capture the change set before housekeeping and slice listeners run.
#[AsDoctrineListener(event: Events::postPersist, priority: 100)]
#[AsDoctrineListener(event: Events::postUpdate, priority: 100)]
final class FrontDeskBookingListener
{
    // Names document the local ID mapping only. Display the name recorded on the booking.
    private const UNIT_IDS = [
        8,  // CentralPark_022
        9,  // IT_001
        26, // Kuxtal_203
        27, // Lagunas_102b
        51, // Mayakoba_102C
        19, // MyMenesse_203
        25, // Mymenesse_506
        14, // SeaTowers_101
        2,  // Singular_111
        30, // Veranto_209
        53, // Xifra_4C
        46, // Xifra_5A
        54, // Xifra_5C
    ];

    public function __construct(
        private readonly NotificationStore $store,
        #[Autowire('%env(int:DASHBOARD_NOTIFICATION_ADMIN_USER_ID)%')] private readonly int $recipientId,
        private readonly LoggerInterface $logger,
        private readonly ?XifraMail $xifra = null,
    ) {}

    public function postPersist(PostPersistEventArgs $args): void
    {
        $booking = $args->getObject();
        if ($booking instanceof AllBookings) $this->notify($booking);
    }

    public function postUpdate(PostUpdateEventArgs $args): void
    {
        $booking = $args->getObject();
        if (!$booking instanceof AllBookings) return;
        $changes = $args->getObjectManager()->getUnitOfWork()->getEntityChangeSet($booking);
        $confirmed = isset($changes['confirmedAt']) && $changes['confirmedAt'][0] === null && $changes['confirmedAt'][1] !== null;
        $hydrated = strcasecmp(trim((string) ($changes['guestName'][0] ?? '')), 'Missing email') === 0
            && strcasecmp((string) $booking->getSource(), 'Airbnb') === 0;
        $wasHold = strcasecmp(trim((string) ($changes['guestType'][0] ?? '')), 'hold') === 0;
        if ($confirmed || $hydrated) $this->notify($booking, $confirmed, $confirmed && $wasHold && !$hydrated);
    }

    private function notify(AllBookings $booking, bool $confirmed = false, bool $newEvent = true): void
    {
        $unit = trim((string) $booking->getUnitName());
        $type = strtolower(trim((string) $booking->getGuestType()));
        $status = strtolower(trim((string) $booking->getStatus()));
        $guest = trim((string) $booking->getGuestName());
        $in = $booking->getCheckIn();
        $out = $booking->getCheckOut();
        if (!$booking->getId() || !in_array($booking->getUnitId(), self::UNIT_IDS, true)
            || in_array($type, ['owner', 'block'], true) || (!$confirmed && $type === 'hold')
            || in_array($status, ['cancelled', 'canceled', 'expired', 'block', 'hold'], true)
            || strcasecmp($guest, 'Missing email') === 0 || !$in || !$out || $out <= $in) {
            return;
        }

        // DBAL uses a savepoint inside the booking transaction. Never flush the ORM here.
        try {
            $metadata = $this->xifra?->metadata($booking, $confirmed, $newEvent) ?? [];
            $automatic = (bool) $metadata;
            if ($automatic && !in_array($status, ['upcoming','ongoing','active','confirmed'], true)) return;
            [$statusCode, $result] = $this->store->import([
                'source' => 'owners2', 'notification_type' => 'front_desk_booking',
                'external_id' => (string) $booking->getId(),
                'unit_id' => $booking->getUnitId(), 'unit_name' => $unit,
                'guest_name' => $guest, 'guests' => $booking->getGuests(),
                'check_in' => $in->format('Y-m-d'), 'check_out' => $out->format('Y-m-d'),
                ...$metadata,
            ], !empty($metadata['xifra_mailpit']) && !$this->recipientId ? 1 : $this->recipientId);
            if ($automatic && $statusCode === 201) $this->xifra->queue($result['id']);
            if ($statusCode < 400) return;
        } catch (\Throwable $error) {
            // Avoid logging the payload or interfering with booking creation.
            $statusCode = $error::class;
        }
        $this->logger->warning('Front desk notification unavailable for booking {id}: {reason}', [
            'id' => $booking->getId(), 'reason' => $statusCode,
        ]);
    }
}

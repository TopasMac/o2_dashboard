<?php

namespace App\Command;

use Doctrine\ORM\EntityManagerInterface;
use App\Entity\AllBookings;
use App\Service\HKCleaningManager;
use App\Service\HoldExpiryPolicy;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Types\Types;
use App\Service\ReservationStatus;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;

#[AsCommand(
    name: 'app:update-booking-status',
    description: 'Updates booking status based on check-in and check-out dates'
)]
class UpdateBookingStatusCommand extends Command
{
    private EntityManagerInterface $entityManager;
    private HKCleaningManager $hkCleaningManager;

    public function __construct(EntityManagerInterface $entityManager, HKCleaningManager $hkCleaningManager)
    {
        parent::__construct();
        $this->entityManager = $entityManager;
        $this->hkCleaningManager = $hkCleaningManager;
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $now = new \DateTimeImmutable('now', new \DateTimeZone(ReservationStatus::TIMEZONE));
        $dates = ReservationStatus::transitionDates($now);
        $connection = $this->entityManager->getConnection();

        // Expiry takes precedence over date-derived status, including legacy Private Holds.
        // Only hydrate expiry candidates so ordinary bulk-updated rows are not cached stale
        // before the housekeeping pass below.
        $expiredHoldIds = [];
        $holdIds = $connection->fetchFirstColumn(
            "SELECT id FROM all_bookings
             WHERE confirmed_at IS NULL
               AND (LOWER(TRIM(COALESCE(guest_type, ''))) = 'hold' OR LOWER(TRIM(COALESCE(status, ''))) = 'hold')
               AND LOWER(TRIM(COALESCE(status, ''))) NOT IN ('cancelled', 'canceled')
               AND (LOWER(TRIM(COALESCE(status, ''))) = 'expired' OR hold_expires_at <= :now)",
            ['now' => $now],
            ['now' => Types::DATETIME_IMMUTABLE],
        );
        foreach ($holdIds as $holdId) {
            $hold = $this->entityManager->getRepository(AllBookings::class)->find((int) $holdId);
            if ($hold instanceof AllBookings && HoldExpiryPolicy::expireIfDue($hold, $now)) {
                $this->entityManager->persist($hold);
                $expiredHoldIds[] = (int) $holdId;
            }
        }
        if ($expiredHoldIds) {
            $this->entityManager->flush();
        }
        // Use the policy's result rather than reproducing its rules in every UPDATE.
        $holdExclusion = $expiredHoldIds ? ' AND id NOT IN (:expiredHolds)' : '';
        $holdParams = $expiredHoldIds ? ['expiredHolds' => $expiredHoldIds] : [];
        $holdTypes = $expiredHoldIds ? ['expiredHolds' => ArrayParameterType::INTEGER] : [];

        $past = $connection->executeStatement(
            "UPDATE all_bookings
             SET status = 'Past'
             WHERE source <> 'Owners2'{$holdExclusion}
               AND LOWER(COALESCE(status, '')) NOT IN ('cancelled', 'canceled')
               AND check_out <= :lastDeparted
               AND status <> 'Past'",
            ['lastDeparted' => $dates['lastDeparted']] + $holdParams,
            $holdTypes,
        );

        $upcoming = $connection->executeStatement(
            "UPDATE all_bookings
             SET status = 'Upcoming'
             WHERE source <> 'Owners2'{$holdExclusion}
               AND LOWER(COALESCE(status, '')) NOT IN ('cancelled', 'canceled')
               AND check_in > :lastArrived
               AND check_out > :lastDeparted
               AND status <> 'Upcoming'",
            ['lastArrived' => $dates['lastArrived'], 'lastDeparted' => $dates['lastDeparted']] + $holdParams,
            $holdTypes,
        );

        $ongoing = $connection->executeStatement(
            "UPDATE all_bookings
             SET status = 'Ongoing'
             WHERE source <> 'Owners2'{$holdExclusion}
               AND LOWER(COALESCE(status, '')) NOT IN ('cancelled', 'canceled')
               AND check_in <= :lastArrived
               AND check_out > :lastDeparted
               AND status <> 'Ongoing'",
            ['lastArrived' => $dates['lastArrived'], 'lastDeparted' => $dates['lastDeparted']] + $holdParams,
            $holdTypes,
        );

        $pastBlocks = $connection->executeStatement(
            "UPDATE all_bookings
             SET status = 'Past'
             WHERE source = 'Owners2'{$holdExclusion}
               AND LOWER(guest_type) IN ('block', 'cleaning', 'maintenance', 'late check-out')
               AND LOWER(COALESCE(status, '')) NOT IN ('cancelled', 'canceled')
               AND check_out < :today
               AND status <> 'Past'",
            ['today' => $dates['today']] + $holdParams,
            $holdTypes,
        );

        // Apply the idempotent booking -> cleaning policy only from the cutoff onward.
        // Active/Past reservations create or retain a cleaning without completing it;
        // Cancelled reservations remove their booking-driven cleaning.
        $hkSynced = 0;
        $hkCreated = 0;
        $hkRemoved = 0;
        $hkErrors = 0;

        $bookingIds = $connection->fetchFirstColumn(
            "SELECT id
             FROM all_bookings
             WHERE check_out >= :cutoff
               AND LOWER(COALESCE(status, '')) IN ('upcoming', 'ongoing', 'past', 'cancelled', 'canceled')
             ORDER BY id ASC",
            ['cutoff' => HKCleaningManager::RECONCILIATION_POLICY_START],
        );

        foreach ($bookingIds as $bookingId) {
            try {
                $booking = $this->entityManager->getRepository(AllBookings::class)->find((int)$bookingId);
                if (!$booking instanceof AllBookings) {
                    continue;
                }

                $result = $this->hkCleaningManager->syncCheckoutCleaningForBooking($booking);
                $hkSynced++;
                $hkCreated += (int)($result['created'] ?? 0);
                $hkRemoved += (int)($result['removed'] ?? 0);
            } catch (\Throwable $e) {
                $hkErrors++;
            }
        }

        $output->writeln(sprintf(
            'Booking statuses updated successfully. Past: %d, Upcoming: %d, Ongoing: %d, Past blocks: %d, HK synced: %d, HK created: %d, HK removed: %d, HK errors: %d.',
            $past + $pastBlocks,
            $upcoming,
            $ongoing,
            $pastBlocks,
            $hkSynced,
            $hkCreated,
            $hkRemoved,
            $hkErrors
        ));

        return Command::SUCCESS;
    }
}

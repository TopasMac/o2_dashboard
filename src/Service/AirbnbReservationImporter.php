<?php

declare(strict_types=1);

namespace App\Service;

use App\Entity\Unit;
use App\Service\ICal\IcalUnitPolicy;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Doctrine\DBAL\LockMode;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Log\LoggerInterface;

final class AirbnbReservationImporter
{
    public function __construct(
        private EntityManagerInterface $em,
        private BookingProcessingService $processor,
        private AirbnbCalendarGuard $guard,
        private LoggerInterface $logger,
    ) {}

    public function import(array $data): array
    {
        try {
            $input = AirbnbReservationInput::parse($data);
        } catch (\InvalidArgumentException $e) {
            return $this->error(422, $e->getMessage());
        }

        $db = $this->em->getConnection();
        try {
            if ($input->preview) {
                return $this->process($input);
            }

            return AirbnbReservationLock::run($db, $input->record->getConfirmationCode(),
                fn () => $db->transactional(fn () => $this->process($input)));
        } catch (UniqueConstraintViolationException) {
            return $this->error(409, 'Concurrent or conflicting import. Recheck before retrying.');
        } catch (\Throwable $e) {
            $this->logger->error('Airbnb reservation processing failed.', ['type' => $e::class]);
            return $this->error(500, 'Reservation processing failed.');
        }
    }

    private function process(AirbnbReservationInput $input): array
    {
        $record = $input->record;
        $code = $record->getConfirmationCode();
        $units = $this->em->getRepository(Unit::class)->findBy(['airbnbId' => $input->listingId], null, 2);
        if (count($units) !== 1) {
            return $units ? $this->error(409, 'Ambiguous listing_id.') : $this->error(422, 'Unknown listing_id.');
        }
        $unit = $units[0];
        if (!$input->preview) {
            $this->em->refresh($unit, LockMode::PESSIMISTIC_READ);
        }
        if ($unit->getAirbnbId() !== $input->listingId || IcalUnitPolicy::isInactive($unit)) {
            return $this->error(422, 'Inactive or remapped listing.');
        }

        $matches = $this->guard->bookings($code, !$input->preview);
        if (count($matches) > 1) {
            return $this->error(409, 'Multiple bookings share this code.');
        }
        $booking = $matches[0] ?? null;
        $replacement = null;
        $action = 'created';
        if ($booking) {
            if ($booking->getUnitId() !== $unit->getId() || $booking->getSource() !== 'Airbnb'
                || in_array(strtolower((string) $booking->getStatus()), ['cancelled', 'canceled', 'expired', 'suspected_cancelled'], true)
                || ($booking->getConfirmationCode() && $booking->getConfirmationCode() !== $code)
                || ($booking->getReservationCode() && $booking->getReservationCode() !== $code)
                || $booking->getCheckIn()?->format('Y-m-d') !== $record->getCheckIn()
                || $booking->getCheckOut()?->format('Y-m-d') !== $record->getCheckOut()) {
                return $this->error(409, 'Booking identity, status or dates conflict.');
            }
            if ($this->guard->isPlaceholder($booking)) {
                $event = $this->guard->eligibleEvent(
                    $booking, $unit, $code, $record->getCheckIn(), $record->getCheckOut(), !$input->preview
                );
                if (!$event) {
                    return $this->error(409, 'Unsafe iCal placeholder or conflicting calendar reservation.');
                }
                if ($booking->getIcalEvent() === null) {
                    $replacement = $event;
                }
                $action = 'updated_ical';
            } elseif ($booking->getBookingDate()?->format('Y-m-d') === $record->getBookingDate()->format('Y-m-d')
                && $booking->getGuestName() === $record->getGuestName() && $booking->getGuests() === $record->getGuests()
                && $booking->getPayout() === $record->getPayout() && $booking->getRoomFee() === $record->getRoomFee()
                && $booking->getCleaningFee() === $record->getCleaningFee()) {
                $action = 'duplicate';
            } else {
                return $this->error(409, 'Existing booking differs from the import.');
            }
        }

        $db = $this->em->getConnection();
        if ($input->recoverLegacy && $action !== 'duplicate') {
            if ($action !== 'updated_ical') {
                return $this->error(409, 'Recovery requires an eligible iCal placeholder.');
            }
            $stage = $db->fetchAssociative(
                'SELECT * FROM airbnb_email_import WHERE confirmation_code = ?'.($input->preview ? '' : ' FOR UPDATE'),
                [$code],
            );
            if (!$stage || !$this->matchesFailedEmail($stage, $input)) {
                return $this->error(409, 'No compatible failed legacy email.');
            }
            $action = 'recovered_legacy';
        } elseif ($action !== 'duplicate' && $db->fetchOne('SELECT id FROM airbnb_email_import WHERE confirmation_code = ?', [$code])) {
            if ($input->preview && $replacement !== null) {
                return [409, [
                    'status' => 'conflict', 'persisted' => false,
                    'message' => 'Replacement event matched but a staging record already exists.',
                    'booking_id' => $booking->getId(), 'replacement_event_id' => $replacement->getId(),
                ]];
            }
            return $this->error(409, 'An import already exists for this code.');
        }
        $write = !$input->preview && $action !== 'duplicate';
        if ($write && $action !== 'recovered_legacy') {
            // Claim the unique staging code without firing the legacy full-table postPersist listener.
            $db->insert('airbnb_email_import', [
                ...$input->audit,
                'import_method' => 'structured_api',
                'imported_at' => gmdate('Y-m-d H:i:s'),
                'confirmation_code' => $code, 'source' => 'Airbnb', 'unit_id' => (string) $unit->getId(),
                'booking_date' => $record->getBookingDate()->format('Y-m-d'), 'listing_name' => $record->getListingName(),
                'guest_name' => $record->getGuestName(), 'guests' => $record->getGuests(),
                'check_in' => $record->getCheckIn(), 'check_out' => $record->getCheckOut(),
                'room_fee' => $record->getRoomFee(), 'cleaning_fee' => $record->getCleaningFee(), 'payout' => $record->getPayout(),
            ]);
        }
        if ($write) {
            if ($replacement !== null) {
                $booking->setIcalEvent($replacement);
            }
            $booking = $this->processor->saveReservation($input, $unit, $booking);
        }

        return [$write && $action === 'created' ? 201 : 200, [
            'status' => $input->preview ? 'preview' : $action, 'action' => $action, 'persisted' => $write,
            'confirmation_code' => $code, 'booking_id' => $booking?->getId(), 'unit_id' => $unit->getId(),
            'unit_name' => $unit->getUnitName(), 'nights' => $input->in->diff($input->out)->days,
            'replacement_event_id' => $replacement?->getId(),
            'room_fee' => $record->getRoomFee(), 'payout' => $record->getPayout(),
        ]];
    }

    private function matchesFailedEmail(array $stage, AirbnbReservationInput $input): bool
    {
        $record = $input->record;
        if (!in_array($stage['import_method'], [null, 'legacy_email'], true)
            || $stage['source'] !== 'Airbnb' || $stage['confirmation_code'] !== $record->getConfirmationCode()
            || $stage['unit_id'] !== null || $stage['booking_date'] !== $record->getBookingDate()->format('Y-m-d')
            || trim($stage['guest_name']) !== $record->getGuestName()
            || mb_strtolower(trim($stage['listing_name'])) !== mb_strtolower($record->getListingName())
            || (int) $stage['guests'] !== $record->getGuests()
            || $stage['cleaning_fee'] === null || (float) $stage['cleaning_fee'] !== $record->getCleaningFee()
            || (float) $stage['payout'] !== $record->getPayout() || $stage['room_fee'] === null
            || !in_array((float) $stage['room_fee'], [$record->getRoomFee(), $input->grossNightlyRate], true)) {
            return false;
        }

        // Require one failed extraction and one matching day/month. Never ignore a conflicting date.
        $failed = 0;
        foreach (['check_in' => $input->in, 'check_out' => $input->out] as $field => $expected) {
            $value = trim($stage[$field]);
            if (preg_match('/^([0-9]{1,2})\s+([a-z]+)$/iD', $value, $parts)
                && in_array(strtolower($parts[2]), [strtolower($expected->format('M')), strtolower($expected->format('F'))], true)) {
                if ((int) $parts[1] !== (int) $expected->format('j')) {
                    return false;
                }
            } elseif (preg_match('/^(N\/A|[0-9]{1,2}\s+stars?)$/iD', $value)) {
                ++$failed;
            } else {
                return false;
            }
        }

        return $failed === 1;
    }

    private function error(int $http, string $message): array
    {
        return [$http, ['status' => match ($http) {409 => 'conflict', 422 => 'invalid', default => 'error'},
            'message' => $message, 'persisted' => false]];
    }
}

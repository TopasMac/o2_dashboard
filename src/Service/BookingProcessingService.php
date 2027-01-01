<?php

namespace App\Service;

use App\Entity\AirbnbEmailImport;
use App\Entity\Unit;
use App\Entity\AllBookings;
use Doctrine\DBAL\LockMode;
use Doctrine\ORM\EntityManagerInterface;
use App\Service\BookingAggregatorService;
use App\Service\ICal\IcalUnitPolicy;
use App\Service\MonthSliceRefresher;

class BookingProcessingService
{
    private EntityManagerInterface $em;
    private BookingAggregatorService $aggregator;
    private MonthSliceRefresher $refresher;

    public function __construct(EntityManagerInterface $em, BookingAggregatorService $aggregator, MonthSliceRefresher $refresher, private AirbnbCalendarGuard $guard)
    {
        $this->em = $em;
        $this->aggregator = $aggregator;
        $this->refresher = $refresher;
    }

    public function processAirbnbEmails(): ?\App\Entity\AllBookings
    {
        $db = $this->em->getConnection();
        foreach ($this->em->getRepository(AirbnbEmailImport::class)->findAll() as $email) {
            AirbnbReservationLock::run($db, strtoupper($email->getConfirmationCode()),
                fn () => $db->transactional(fn () => $this->processLegacyEmail($email)));
        }

        return null;
    }

    // Called within the insert transaction by postPersist, or per row by the batch command.
    public function processLegacyEmail(AirbnbEmailImport $email): void
    {
        $matches = $this->guard->bookings($email->getConfirmationCode(), true);
        if ($matches) {
            if (count($matches) === 1 && $this->canEnrichLegacy($matches[0], $email)) {
                $this->hydrateIcalPlaceholder($matches[0], $email);
            }
            return;
        }

        $unit = $this->em->getRepository(Unit::class)->findOneBy(['listingName' => $email->getListingName()]);
        $this->createBooking($email, $unit,
            $this->guessDateFromText($email->getBookingDate(), $email->getCheckIn()),
            $this->guessDateFromText($email->getBookingDate(), $email->getCheckOut()));
    }

    public function canEnrichLegacy(AllBookings $booking, AirbnbEmailImport $email): bool
    {
        if (!$this->guard->isPlaceholder($booking) || !$booking->getIcalEvent() || !$email->getListingName()) {
            return false;
        }
        $units = $this->em->getRepository(Unit::class)->findBy(['listingName' => $email->getListingName()], null, 2);
        if (count($units) !== 1) {
            return false;
        }
        $this->em->refresh($units[0], LockMode::PESSIMISTIC_READ);
        if (IcalUnitPolicy::isInactive($units[0]) || strcasecmp((string) $units[0]->getListingName(), $email->getListingName()) !== 0
            || ($email->getUnitId() !== null && (string) $units[0]->getId() !== $email->getUnitId())) {
            return false;
        }
        $in = $this->guessDateFromText($email->getBookingDate(), $email->getCheckIn());
        $out = $this->guessDateFromText($email->getBookingDate(), $email->getCheckOut());
        if (!$in || !$out || $out <= $in) {
            return false;
        }
        // PHP normalizes invalid dates such as 31 Apr. Require the original day and month.
        foreach ([[$email->getCheckIn(), $in], [$email->getCheckOut(), $out]] as [$text, $date]) {
            if (!preg_match('/^(\d{1,2})\s+([a-z]+)$/iD', trim($text), $parts)
                || (int) $parts[1] !== (int) $date->format('j')
                || !in_array(strtolower($parts[2]), [strtolower($date->format('M')), strtolower($date->format('F'))], true)) {
                return false;
            }
        }

        return $this->guard->eligibleEvent($booking, $units[0], $email->getConfirmationCode(),
            $in->format('Y-m-d'), $out->format('Y-m-d'), true) !== null;
    }

    public function saveReservation(AirbnbReservationInput $input, Unit $unit, ?AllBookings $placeholder): AllBookings
    {
        if ($placeholder !== null) {
            if (!$placeholder->getIcalEvent() || !$this->guard->isPlaceholder($placeholder) || $placeholder->getUnitId() !== $unit->getId()) {
                throw new \LogicException('Invalid iCal placeholder.');
            }
            $this->hydrateIcalPlaceholder($placeholder, $input->record, $input);
            return $placeholder;
        }

        return $this->createBooking($input->record, $unit, $input->in, $input->out, true)
            ?? throw new \LogicException('Invalid reservation dates.');
    }

    private function createBooking(
        AirbnbEmailImport $email, ?Unit $unit, ?\DateTimeInterface $checkIn,
        ?\DateTimeInterface $checkOut, bool $structured = false,
    ): ?AllBookings {
        $bookingDate = $email->getBookingDate();
        $booking = new AllBookings();
        if ($structured) {
            $booking->setLastUpdatedAt(new \DateTimeImmutable());
            $booking->setLastUpdatedVia('airbnb-import');
        }
        $booking->setBookingDate($bookingDate);
        BookingOrigin::copy($email, $booking);
        $booking->setSource('Airbnb');
        $booking->setPaymentMethod('platform');
        $booking->setGuestType('Airbnb_guest');
        $booking->setConfirmationCode($email->getConfirmationCode());
        $booking->setGuestName($email->getGuestName());
        $booking->setGuests($email->getGuests());
        $booking->setCheckIn($checkIn);
        $booking->setCheckOut($checkOut);
        // Calculate number of nights (checkOut is departure day, exclusive)
        if ($checkIn && $checkOut) {
            $days = $checkIn->diff($checkOut)->days;
            // Safety: never allow negative/zero nights for valid ranges
            if ($days <= 0) {
                return null;
            }
            $booking->setDays($days);
        } else {
            // Skip entry if we can't calculate days
            return null;
        }
        // Determine booking status
        $booking->setStatus(strtolower(ReservationStatus::resolve($checkIn, $checkOut)));
        $booking->setPayout($email->getPayout());
        $booking->setCleaningFee($email->getCleaningFee());
        $booking->setRoomFee($email->getRoomFee());

        if ($unit) {
            $email->setUnitId($unit->getId());
            $booking->setUnitId($unit->getId());
            $booking->setUnitName($unit->getUnitName()); // Use friendly name from unit table
            $booking->setCity($unit->getCity());
            $paymentType = $unit->getPaymentType() ?? 'OWNERS2';
            $booking->setPaymentType($paymentType);

            if ($paymentType === 'OWNERS2') {
                $taxPercent = 12;
                $commissionPercent = 20;
            } elseif ($paymentType === 'CLIENT') {
                $taxPercent = 0;
                $commissionPercent = 20;
            } else {
                $taxPercent = null;
                $commissionPercent = null;
            }

            $booking->setTaxPercent($taxPercent);

            $taxAmount = ($taxPercent / 100) * $booking->getPayout();
            $booking->setTaxAmount($taxAmount);

            $netPayout = $booking->getPayout() - $taxAmount;
            $booking->setNetPayout($netPayout);

            if ($paymentType === 'OWNERS2') {
                $commissionValue = ($booking->getNetPayout() - $booking->getCleaningFee()) * ($commissionPercent / 100);
            } elseif ($paymentType === 'CLIENT') {
                $commissionValue = ($booking->getRoomFee() * $booking->getDays()) * ($commissionPercent / 100);
            } else {
                $commissionValue = null;
            }

            $booking->setCommissionPercent($commissionPercent);
            $booking->setCommissionValue($commissionValue);

            if ($commissionValue !== null) {
                $clientIncome = $booking->getNetPayout() - $booking->getCleaningFee() - $commissionValue;
                $o2Total = $commissionValue + $booking->getCleaningFee();

                $booking->setClientIncome($clientIncome);
                $booking->setO2Total($o2Total);
            }
        }
        // Mark Airbnb imports as paid so downstream logic and slicer behave as expected
        if ($booking->getSource() === 'Airbnb') {
            $booking->setIsPaid(true);
        }
        // Normalize commission_base and derived amounts
        $this->aggregator->recalculateAllBookingFields($booking);
        // OWNER override: when the owner books their own unit
        if (strtoupper((string) $booking->getGuestType()) === 'OWNER') {
            if (method_exists($booking, 'setCommissionBase')) {
                $booking->setCommissionBase(0.0);
            }
            $booking->setO2Total((float) ($booking->getCleaningFee() ?? 0));
            $booking->setTaxPercent(0);
            $booking->setCommissionPercent(0);
        }
        $this->em->persist($booking);
        // Flush now so the booking gets an ID we can use for slicing
        $this->em->flush();
        // Auto-create month slices now that we have a booking ID
        try {
            $in  = $booking->getCheckIn();
            $out = $booking->getCheckOut();
            if ($booking->getId() && $in instanceof \DateTimeInterface && $out instanceof \DateTimeInterface) {
                @error_log('[BookingProcessingService] creating slices for bookingId='.(int)$booking->getId());
                $this->refresher->refreshForBooking((int)$booking->getId(), $in, $out);
                @error_log('[BookingProcessingService] slices created for bookingId='.(int)$booking->getId());
            } else {
                @error_log('[BookingProcessingService] skipping slices (no id or dates)');
            }
        } catch (\Throwable $e) {
            if ($structured) {
                throw $e;
            }
            @error_log('[BookingProcessingService] month-slice refresh failed for bookingId='.(int)$booking->getId().': '.$e->getMessage());
        }

        return $booking;
    }

    private function hydrateIcalPlaceholder(AllBookings $booking, AirbnbEmailImport $email, ?AirbnbReservationInput $input = null): void
    {
        $bookingDate = $email->getBookingDate();
        $checkIn = $input?->in ?? $this->guessDateFromText($bookingDate, $email->getCheckIn());
        $checkOut = $input?->out ?? $this->guessDateFromText($bookingDate, $email->getCheckOut());
        if (!$checkIn || !$checkOut || $checkOut <= $checkIn) {
            return;
        }

        $days = $checkIn->diff($checkOut)->days;
        if ($days <= 0) {
            return;
        }

        // Hydrate the managed placeholder without replacing its ID, unit,
        // iCalendar association, reservation code, or reconciliation metadata.
        if ($booking->getUnitId() !== null) {
            $email->setUnitId($booking->getUnitId());
        }
        $booking->setBookingDate($bookingDate);
        $booking->setSource('Airbnb');
        $booking->setPaymentMethod('platform');
        $booking->setGuestType('Airbnb_guest');
        $booking->setConfirmationCode($email->getConfirmationCode());
        $booking->setGuestName($email->getGuestName());
        $booking->setGuests($email->getGuests());
        $booking->setCheckIn($checkIn);
        $booking->setCheckOut($checkOut);
        $booking->setDays($days);
        $booking->setPayout($email->getPayout());
        $booking->setCleaningFee($email->getCleaningFee());
        $booking->setRoomFee($email->getRoomFee());
        $booking->setIsPaid(true);

        $this->aggregator->recalculateAllBookingFields($booking);
        $booking->setLastUpdatedAt(new \DateTimeImmutable());
        $booking->setLastUpdatedVia($input ? 'airbnb-import' : 'email');

        $this->em->persist($booking);
        // The existing AllBookingsHKCleaningsListener handles checkout-cleaning sync.
        $this->em->flush();

        try {
            $in = $booking->getCheckIn();
            $out = $booking->getCheckOut();
            if ($booking->getId() && $in instanceof \DateTimeInterface && $out instanceof \DateTimeInterface) {
                $this->refresher->refreshForBooking((int) $booking->getId(), $in, $out);
            }
        } catch (\Throwable $e) {
            if ($input !== null) {
                throw $e;
            }
            @error_log('[BookingProcessingService] month-slice refresh failed for hydrated bookingId='.(int)$booking->getId().': '.$e->getMessage());
        }
    }

    private function guessDateFromText(?\DateTimeInterface $baseDate, ?string $text): ?\DateTimeInterface
    {
        if (!$text || !$baseDate) return null;

        // Example input: "20 Jun"
        if (preg_match('/(\d{1,2})\s+([A-Za-z]{3})/', $text, $matches)) {
            $day = (int)$matches[1];
            $monthStr = $matches[2];
            $month = date_parse($monthStr)['month'];

            if (!$month) return null;

            $year = (int)$baseDate->format('Y');

            // If the month has already passed, assume next year
            if ($month < (int)$baseDate->format('n')) {
                $year += 1;
            }

            return \DateTime::createFromFormat('Y-n-j', "$year-$month-$day") ?: null;
        }

        return null;
    }
}

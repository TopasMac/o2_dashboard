<?php

namespace App\Service;

use App\Entity\HKCleanings;
use App\Entity\HKTransactions;
use App\Entity\HKCleaningChecklist;
use App\Entity\HKCleaningChecklistFile;
use App\Entity\Employee;
use App\Entity\User;
use App\Entity\Unit;
use App\Entity\TransactionCategory;
use App\Service\HKCleaningRateResolver;
use DateTimeZone;
use App\Service\Document\DocumentUploadService;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\File\UploadedFile;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

use App\Entity\AllBookings;

class HKCleaningManager
{
    public const RECONCILIATION_POLICY_START = HKCleanings::RECONCILIATION_POLICY_START;

    private EntityManagerInterface $em;
    private Connection $conn;
    private HKCleaningRateResolver $rateResolver;
    private DocumentUploadService $documentUploadService;
    private HKCleaningBookingSyncPolicy $bookingSyncPolicy;

    public function __construct(
        EntityManagerInterface $em,
        HKCleaningRateResolver $rateResolver,
        DocumentUploadService $documentUploadService,
        HKCleaningBookingSyncPolicy $bookingSyncPolicy,
        private ?CheckoutCleaningDefaults $checkoutDefaults = null,
    ) {
        $this->em = $em;
        $this->conn = $em->getConnection();
        $this->rateResolver = $rateResolver;
        $this->documentUploadService = $documentUploadService;
        $this->bookingSyncPolicy = $bookingSyncPolicy;
    }

    private function normalizeCity(?string $city): string
    {
        $c = trim((string)($city ?? ''));
        if ($c === '') {
            return '';
        }
        $lc = strtolower($c);
        if (str_contains($lc, 'playa')) {
            return 'Playa del Carmen';
        }
        if (str_contains($lc, 'tulum')) {
            return 'Tulum';
        }
        if (str_contains($lc, 'general')) {
            return 'General';
        }
        return $c;
    }

    private function costCentreFromCity(string $city): string
    {
        $lc = strtolower(trim($city));
        if (str_contains($lc, 'tulum')) {
            return HKCleanings::COST_CENTRE_HK_TULUM;
        }
        if (str_contains($lc, 'playa')) {
            return HKCleanings::COST_CENTRE_HK_PLAYA;
        }
        return HKCleanings::COST_CENTRE_GENERAL;
    }

    /**
     * Booking guest_type -> housekeeping billing target.
     *
     * Rules (start simple):
     * - guest_type=owner => bill_to=CLIENT (owner stays are billed to the unit's Client)
     * - otherwise        => bill_to=OWNERS2
     */
    private function billToFromGuestType(?string $guestType): string
    {
        $gt = strtolower(trim((string)($guestType ?? '')));
        if ($gt === 'owner') {
            return 'CLIENT';
        }
        return 'OWNERS2';
    }

    /**
     * Create/update the booking-driven checkout/owner cleaning row in hk_cleanings.
     *
     * This is the single source of truth for hk_cleanings rows that come from AllBookings.
     * It normalizes city/guestType and delegates idempotency + safe updates to bulkCreate().
     *
     * Rules (simple):
     * - guestType=owner => cleaning_type=owner, bill_to=CLIENT
     * - otherwise       => cleaning_type=checkout, bill_to=OWNERS2
     *
     * @return array Summary returned by bulkCreate()
     */
    public function syncCheckoutCleaningForBooking(AllBookings $booking): array
    {
        $checkOut = method_exists($booking, 'getCheckOut') ? $booking->getCheckOut() : null;
        if (!$checkOut instanceof \DateTimeInterface) {
            return ['created' => 0, 'skipped' => 1, 'ledgerCreated' => 0];
        }

        $checkoutDt = $checkOut instanceof \DateTimeImmutable
            ? $checkOut
            : \DateTimeImmutable::createFromInterface($checkOut);
        if (!$this->usesReconciliationPolicy($checkoutDt)) {
            return ['created' => 0, 'skipped' => 1, 'ledgerCreated' => 0];
        }

        // Resolve unit + city (prefer relation; fall back to scalar fields)
        $unit = method_exists($booking, 'getUnit') ? $booking->getUnit() : null;
        $unitId = null;
        $cityRaw = '';

        if ($unit instanceof Unit && method_exists($unit, 'getId')) {
            $unitId = (int)$unit->getId();
            $cityRaw = method_exists($unit, 'getCity') ? (string)($unit->getCity() ?? '') : '';
        } else {
            if (method_exists($booking, 'getUnitId')) {
                $unitId = (int)($booking->getUnitId() ?? 0);
            }
            if (method_exists($booking, 'getCity')) {
                $cityRaw = (string)($booking->getCity() ?? '');
            }
        }

        if (!$unitId) {
            return ['created' => 0, 'skipped' => 1, 'ledgerCreated' => 0];
        }
        if (!$unit instanceof Unit) {
            $unit = $this->em->getRepository(Unit::class)->find($unitId);
            if (!$unit instanceof Unit) {
                return ['created' => 0, 'skipped' => 1, 'ledgerCreated' => 0];
            }
            $cityRaw = (string)($unit->getCity() ?? $cityRaw);
        }

        $bookingStatus = strtolower(trim((string)(
            method_exists($booking, 'getStatus') ? ($booking->getStatus() ?? '') : ''
        )));
        $reservationCode = method_exists($booking, 'getConfirmationCode') ? $booking->getConfirmationCode() : null;
        if (($reservationCode === null || $reservationCode === '') && method_exists($booking, 'getReservationCode')) {
            $reservationCode = $booking->getReservationCode();
        }

        if (in_array($bookingStatus, ['cancelled', 'canceled'], true)) {
            $removed = $this->removeCleaningsForCancelledBooking(
                $booking,
                $unit,
                $checkoutDt,
                $reservationCode,
            );

            return [
                'created' => 0,
                'skipped' => $removed > 0 ? 0 : 1,
                'removed' => $removed,
                'ledgerCreated' => 0,
            ];
        }

        // Normalize + validate guest type
        // Only these guest types should generate an hk_cleanings row from bookings:
        //   owner, previous, new, airbnb_guest
        // Anything else (including hold/block) should be ignored.
        $guestTypeRaw = method_exists($booking, 'getGuestType')
            ? strtolower(trim((string)($booking->getGuestType() ?? '')))
            : '';

        // Normalize common variants
        $guestTypeRaw = str_replace(['-', ' '], '_', $guestTypeRaw);
        if ($guestTypeRaw === 'airbnb' || $guestTypeRaw === 'airbnbguest') {
            $guestTypeRaw = 'airbnb_guest';
        }

        // Explicitly ignore hold/block (and any other unsupported values)
        $allowedGuestTypes = ['owner', 'previous', 'new', 'airbnb_guest'];
        if (!in_array($guestTypeRaw, $allowedGuestTypes, true)) {
            return ['created' => 0, 'skipped' => 1, 'ledgerCreated' => 0];
        }

        $guestType = $guestTypeRaw;

        $city = $this->normalizeCity($cityRaw);
        $checkoutYmd = $checkoutDt->format('Y-m-d');

        $notes = method_exists($booking, 'getNotes') ? (string)($booking->getNotes() ?? '') : '';

        if (!in_array($bookingStatus, ['upcoming', 'ongoing', 'past'], true)) {
            return ['created' => 0, 'skipped' => 1, 'ledgerCreated' => 0];
        }

        // Explicit defaults (bulkCreate also defaults these, but we send them to keep behavior consistent)
        $billTo = $this->billToFromGuestType($guestType);
        $costCentre = $this->costCentreFromCity($city);
        $cleaningType = $guestType === 'owner' ? HKCleanings::TYPE_OWNER : HKCleanings::TYPE_CHECKOUT;

        $existingBeforeSync = $this->findBookingCleaning(
            $booking,
            $unit,
            $checkoutDt,
            $cleaningType,
            $reservationCode,
        );
        if ($existingBeforeSync?->getStatus() === HKCleanings::STATUS_CANCELLED) {
            // A manual cancellation retains its date, notes, costs and reconciliation history.
            $this->deleteTransactionForCleaning($existingBeforeSync);
            return ['created' => 0, 'skipped' => 1, 'ledgerCreated' => 0];
        }
        // Booking synchronization may create or update a cleaning, but a past
        // checkout is not evidence that the work was completed. Preserve any
        // existing manual workflow status; new rows always start pending.
        $cleaningStatus = $this->bookingSyncPolicy->statusFor($existingBeforeSync);

        $payload = [
            'unitId'          => $unitId,
            'city'            => $city,
            'checkoutDate'    => $checkoutYmd,
            'guestType'       => $guestType,
            'bookingId'       => method_exists($booking, 'getId') ? $booking->getId() : null,
            'reservationCode' => $reservationCode,
            'status'          => $cleaningStatus,
            'notes'           => $notes,
            'bill_to'         => $billTo,
            'cost_centre'     => $costCentre,
            // Booking synchronization may preserve an already-done row, but it
            // must never manufacture completion timestamps or actors.
            'finalizeDone'     => false,
        ];

        $result = $this->bulkCreate([$payload]);

        $cleaning = $this->findBookingCleaning(
            $booking,
            $unit,
            $checkoutDt,
            $cleaningType,
            $reservationCode,
        );
        if ($cleaning instanceof HKCleanings) {
            $actualStatus = strtolower(trim((string) $cleaning->getStatus()));
            if ($actualStatus === strtolower(HKCleanings::STATUS_DONE)) {
                $this->deleteTransactionForCleaning($cleaning);
                $this->ensureReconcileRowExistsForDoneCleaning($cleaning);
            } else {
                // Preserve reconciliation details for cancelled/reopened work.
                $this->deleteTransactionForCleaning($cleaning);
            }
        }

        return $result;
    }

    public function usesReconciliationPolicy(\DateTimeInterface $checkoutDate): bool
    {
        return $checkoutDate->format('Y-m-d') >= self::RECONCILIATION_POLICY_START;
    }

    private function findBookingCleaning(
        AllBookings $booking,
        Unit $unit,
        \DateTimeImmutable $checkoutDate,
        string $cleaningType,
        ?string $reservationCode,
    ): ?HKCleanings {
        $repo = $this->em->getRepository(HKCleanings::class);
        $bookingId = (int)($booking->getId() ?? 0);

        if ($bookingId > 0) {
            $cleaning = $repo->findOneBy([
                'bookingId' => $bookingId,
                'cleaningType' => $cleaningType,
            ]);
            if ($cleaning instanceof HKCleanings) {
                return $cleaning;
            }
        }

        if ($reservationCode !== null && trim($reservationCode) !== '') {
            $cleaning = $repo->findOneBy([
                'reservationCode' => $reservationCode,
                'cleaningType' => $cleaningType,
            ]);
            if ($cleaning instanceof HKCleanings) {
                return $cleaning;
            }
        }

        $cleaning = $repo->findOneBy([
            'unit' => $unit,
            'checkoutDate' => $checkoutDate,
            'cleaningType' => $cleaningType,
        ]);

        return $cleaning instanceof HKCleanings ? $cleaning : null;
    }

    private function removeCleaningsForCancelledBooking(
        AllBookings $booking,
        Unit $unit,
        \DateTimeImmutable $checkoutDate,
        ?string $reservationCode,
    ): int {
        $repo = $this->em->getRepository(HKCleanings::class);
        $bookingId = (int)($booking->getId() ?? 0);
        $cleanings = $bookingId > 0 ? $repo->findBy(['bookingId' => $bookingId]) : [];

        if ($cleanings === [] && $reservationCode !== null && trim($reservationCode) !== '') {
            $cleanings = $repo->findBy(['reservationCode' => $reservationCode]);
        }
        $removed = 0;
        foreach ($cleanings as $cleaning) {
            if (!$cleaning instanceof HKCleanings) {
                continue;
            }

            if ($cleaning->getStatus() === HKCleanings::STATUS_CANCELLED) {
                $this->deleteTransactionForCleaning($cleaning);
                continue;
            }
            $this->removePostCutoffAccountingArtifacts($cleaning);

            $cleaningId = (int)($cleaning->getId() ?? 0);
            if ($cleaningId > 0) {
                $this->conn->executeStatement(
                    'DELETE FROM hk_cleanings_recon_notes WHERE hk_cleaning_id = :id',
                    ['id' => $cleaningId],
                );
            }

            $this->em->remove($cleaning);
            $removed++;
        }

        if ($removed > 0) {
            $this->em->flush();
        }

        return $removed;
    }

    private function removePostCutoffAccountingArtifacts(HKCleanings $cleaning): void
    {
        $this->deleteTransactionForCleaning($cleaning);

        $cleaningId = (int)($cleaning->getId() ?? 0);
        if ($cleaningId > 0) {
            $this->conn->executeStatement(
                'DELETE FROM hk_cleanings_reconcile WHERE hk_cleaning_id = :id',
                ['id' => $cleaningId],
            );
        }
    }

    /**
     * Bulk create hk_cleanings rows.
     *
    * @param array $items Each item: [unitId, city, checkoutDate (Y-m-d), cleaningType, bookingId?, reservationCode?, notes?]
     * @param bool $createLedgerForTulum (deprecated, no effect)
     *
     * @return array Summary: [created => int, skipped => int, ledgerCreated => int (always 0)]
     */
    public function bulkCreate(array $items, bool $createLedgerForTulum = true, ?User $actor = null): array
    {
        $created = 0;
        $skipped = 0;
        $ledgerCreated = 0;
        /** @var HKCleanings[] $toFinalize */
        $toFinalize = [];
        /** @var HKCleanings[] $toReconcileOnly */
        $toReconcileOnly = [];

        foreach ($items as $data) {
            if (empty($data['unitId']) || empty($data['checkoutDate'])) {
                $skipped++;
                continue;
            }

            $unit = $this->em->getRepository(Unit::class)->find($data['unitId']);
            if (!$unit) {
                $skipped++;
                continue;
            }

            $guestTypeRaw = isset($data['guestType']) ? strtolower(trim((string)$data['guestType'])) : '';
            // Normalize common variants so bulkCreate behaves consistently with syncCheckoutCleaningForBooking()
            $guestTypeRaw = str_replace(['-', ' '], '_', $guestTypeRaw);
            if ($guestTypeRaw === 'airbnb' || $guestTypeRaw === 'airbnbguest') {
                $guestTypeRaw = 'airbnb_guest';
            }
            if ($guestTypeRaw === 'owner') {
                $cleaningType = HKCleanings::TYPE_OWNER; // use constant
            } else {
                $cleaningType = $data['cleaningType'] ?? HKCleanings::TYPE_CHECKOUT;
            }

            $status = $data['status'] ?? HKCleanings::STATUS_PENDING; // auto-created rows start as pending
            $finalizeDone = (bool)($data['finalizeDone'] ?? true);
            $city = $this->normalizeCity($data['city'] ?? ($unit->getCity() ?? ''));

            // Defaults
            $defaultBillTo = $this->billToFromGuestType($guestTypeRaw);
            $defaultCostCentre = $this->costCentreFromCity($city);

            $checkoutDateYmd = $data['checkoutDate'];
            $checkoutDt = new \DateTimeImmutable($checkoutDateYmd);

            // check if already exists
            // 1) Prefer stable keys that survive checkout date changes: bookingId, reservationCode (without date)
            // 2) Then fallback to reservationCode + date and unit + date + type
            $reservationCode = $data['reservationCode'] ?? null;
            $bookingId = $data['bookingId'] ?? null;
            $existing = null;
            $repo = $this->em->getRepository(HKCleanings::class);

            // A) bookingId + cleaningType (most stable)
            if ($bookingId) {
                $existing = $repo->findOneBy([
                    'bookingId' => $bookingId,
                    'cleaningType' => $cleaningType,
                ]);
            }

            // B) reservationCode only (stable even if date changes)
            if (!$existing && $reservationCode) {
                $existing = $repo->findOneBy([
                    'reservationCode' => $reservationCode,
                    'cleaningType' => $cleaningType,
                ]);
            }

            // C) reservationCode + date (legacy)
            if (!$existing && $reservationCode) {
                $existing = $repo->findOneBy([
                    'reservationCode' => $reservationCode,
                    'checkoutDate' => $checkoutDt,
                ]);
            }

            // D) unit + date + type (last resort)
            if (!$existing) {
                $existing = $repo->findOneBy([
                    'unit' => $unit,
                    'checkoutDate' => $checkoutDt,
                    'cleaningType' => $cleaningType,
                ]);
            }

            if ($existing) {
                // New-policy bookings always follow the booking checkout date. Legacy reported rows stay fixed.
                try {
                    $canMove = $this->usesReconciliationPolicy($checkoutDt);
                    if (!$canMove && method_exists($existing, 'getReportStatus')) {
                        $rs = (string)($existing->getReportStatus() ?? '');
                        $canMove = (strtolower(trim($rs)) === 'pending');
                    }
                    if ($canMove
                        && method_exists($existing, 'getCheckoutDate')
                        && method_exists($existing, 'setCheckoutDate')
                    ) {
                        $cur = $existing->getCheckoutDate();
                        $curDt = $cur instanceof \DateTimeImmutable ? $cur : ($cur instanceof \DateTimeInterface ? \DateTimeImmutable::createFromInterface($cur) : null);
                        if ($curDt && $curDt->format('Y-m-d') !== $checkoutDt->format('Y-m-d')) {
                            $existing->setCheckoutDate($checkoutDt);
                        }
                    }
                } catch (\Throwable $e) {
                    // best-effort; never block bulkCreate
                }

                // Ensure bookingId/reservationCode are attached when missing (helps future reconciliation)
                if ($bookingId && method_exists($existing, 'getBookingId') && method_exists($existing, 'setBookingId')) {
                    $curBid = $existing->getBookingId();
                    if ($curBid === null || $curBid === 0 || $curBid === '0') {
                        $existing->setBookingId($bookingId);
                    }
                }
                if ($reservationCode && method_exists($existing, 'getReservationCode') && method_exists($existing, 'setReservationCode')) {
                    $curRc = $existing->getReservationCode();
                    if ($curRc === null || trim((string)$curRc) === '') {
                        $existing->setReservationCode($reservationCode);
                    }
                }
                if ($actor && strtolower((string)$status) === HKCleanings::STATUS_DONE && $existing->getStatus() !== HKCleanings::STATUS_DONE) {
                    $this->recordCompletion($existing, null, $actor);
                }
                // Update status to requested value (e.g., done after checkbox)
                if (method_exists($existing, 'setStatus')) {
                    $existing->setStatus($status);
                    // If bulkCreate marks an existing row as DONE, also create the hktransactions ledger row.
                    if ($finalizeDone && strtolower((string)$status) === strtolower((string)HKCleanings::STATUS_DONE)) {
                        if ($this->usesReconciliationPolicy($checkoutDt)) {
                            $toReconcileOnly[] = $existing;
                        } else {
                            $toFinalize[] = $existing;
                        }
                    }
                }
                // If cleaning_cost is empty, resolve it now
                if (method_exists($existing, 'getCleaningCost') && method_exists($existing, 'setCleaningCost') && $existing->getCleaningCost() === null) {
                    $resolved = $this->rateResolver->resolveAmountForDateStr((int)$unit->getId(), $city, $checkoutDateYmd);
                    if ($resolved !== null) {
                        $existing->setCleaningCost((string)$resolved);
                    }
                }
                // Respect provided collected fee (accept snake_case and camelCase; 0 is a valid value)
                $o2CollectedFeeRaw = $data['o2_collected_fee'] ?? $data['o2CollectedFee'] ?? null;
                if ($o2CollectedFeeRaw !== null && $o2CollectedFeeRaw !== '') {
                    if (method_exists($existing, 'setO2CollectedFee')) {
                        $existing->setO2CollectedFee((string)$o2CollectedFeeRaw);
                    }
                }

                // Ensure bill_to is set (default from guestType). Only overwrite when safe (report_status pending).
                $billToIncoming = $data['bill_to'] ?? $data['billTo'] ?? null;
                $billToFinal = ($billToIncoming !== null && $billToIncoming !== '') ? (string)$billToIncoming : (string)$defaultBillTo;

                if (method_exists($existing, 'setBillTo') && method_exists($existing, 'getBillTo')) {
                    $curBillTo = (string)($existing->getBillTo() ?? '');
                    $canChangeBillTo = true;
                    if (method_exists($existing, 'getReportStatus')) {
                        $rs = strtolower(trim((string)($existing->getReportStatus() ?? '')));
                        $canChangeBillTo = ($rs === 'pending' || $rs === '');
                    }
                    if (($curBillTo === '' || $canChangeBillTo) && $billToFinal !== '') {
                        $existing->setBillTo($billToFinal);
                    }
                }

                if (array_key_exists('notes', $data) && method_exists($existing, 'setAssignNotes')) {
                    $notes = is_string($data['notes']) ? trim($data['notes']) : null;
                    $existing->setAssignNotes($notes !== '' ? $notes : null);
                }

                // Ensure cost_centre is set (default from city). Only set when missing.
                if (method_exists($existing, 'setCostCentre') && method_exists($existing, 'getCostCentre')) {
                    $curCc = (string)($existing->getCostCentre() ?? '');
                    if (trim($curCc) === '' && $defaultCostCentre !== '') {
                        $existing->setCostCentre($defaultCostCentre);
                    }
                }
                $this->em->persist($existing);
                $skipped++; // count updates under 'skipped' to preserve return shape
                continue;
            }

            // Insert new
            $hk = new HKCleanings();
            $hk->setUnit($unit);
            $hk->setCity($city);
            $hk->setCheckoutDate($checkoutDt);
            $hk->setCleaningType($cleaningType);
            $hk->setBookingId($data['bookingId'] ?? null);
            $hk->setReservationCode($data['reservationCode'] ?? null);
            if (method_exists($hk, 'setAssignNotes')) {
                $notes = is_string($data['notes'] ?? null) ? trim($data['notes']) : null;
                $hk->setAssignNotes($notes !== '' ? $notes : null);
            }

            // bill_to: prefer payload, otherwise default from guestType
            $billToRaw = $data['bill_to'] ?? $data['billTo'] ?? null;
            $billToFinal = ($billToRaw !== null && $billToRaw !== '') ? (string)$billToRaw : (string)$defaultBillTo;
            if ($billToFinal !== '' && method_exists($hk, 'setBillTo')) {
                $hk->setBillTo($billToFinal);
            }

            // cost_centre: prefer payload, otherwise default from city
            $ccRaw = $data['cost_centre'] ?? $data['costCentre'] ?? null;
            $ccFinal = ($ccRaw !== null && $ccRaw !== '') ? (string)$ccRaw : (string)$defaultCostCentre;
            if ($ccFinal !== '' && method_exists($hk, 'setCostCentre')) {
                $hk->setCostCentre($ccFinal);
            }
            if (method_exists($hk, 'setStatus')) {
                $hk->setStatus($status);
            }
            // Resolve and set cleaning_cost at insert time (nullable if no rate)
            if (method_exists($hk, 'setCleaningCost')) {
                $resolved = $this->rateResolver->resolveAmountForDateStr((int)$unit->getId(), $city, $checkoutDateYmd);
                if ($resolved !== null) {
                    $hk->setCleaningCost((string)$resolved);
                }
            }
            // Defaults for o2_collected_fee (charged amount)
            // - checkout: default to Unit cleaning_fee
            // - owner:    default to Unit cleaning_fee
            // - redo:     force to 0 (internal redo, not charged)
            $typeLower = strtolower((string)$cleaningType);
            $isRedo = ($typeLower === 'redo') || (defined(HKCleanings::class . '::TYPE_REDO') && $cleaningType === HKCleanings::TYPE_REDO);
            $isOwner = ($typeLower === strtolower((string)HKCleanings::TYPE_OWNER));
            $isCheckout = ($typeLower === strtolower((string)HKCleanings::TYPE_CHECKOUT));

            if ($isRedo) {
                if (method_exists($hk, 'setO2CollectedFee')) {
                    $hk->setO2CollectedFee('0');
                }
            } else {
                // If caller provided a collected fee, it wins (accept snake_case and camelCase; 0 is valid).
                $o2CollectedFeeRaw = $data['o2_collected_fee'] ?? $data['o2CollectedFee'] ?? null;
                if ($o2CollectedFeeRaw !== null && $o2CollectedFeeRaw !== '' && method_exists($hk, 'setO2CollectedFee')) {
                    $hk->setO2CollectedFee((string)$o2CollectedFeeRaw);
                } else {
                    // For checkout/owner, default collected fee to Unit cleaning_fee if available.
                    if (($isOwner || $isCheckout) && method_exists($unit, 'getCleaningFee') && method_exists($hk, 'setO2CollectedFee')) {
                        $unitFee = $unit->getCleaningFee();
                        if ($unitFee !== null && $unitFee !== '') {
                            $hk->setO2CollectedFee((string)$unitFee);
                        }
                    }
                }
            }

            // Ensure created_at is set if supported and empty
            if (method_exists($hk, 'setCreatedAt')) {
                $getCreatedAt = method_exists($hk, 'getCreatedAt') ? $hk->getCreatedAt() : null;
                if (!$getCreatedAt) {
                    $hk->setCreatedAt(new \DateTimeImmutable());
                }
            }

            if ($actor && strtolower((string)$status) === HKCleanings::STATUS_DONE) {
                $this->recordCompletion($hk, null, $actor);
            }
            // If bulkCreate inserts a row already marked DONE, also create the hktransactions ledger row.
            if ($finalizeDone && strtolower((string)$status) === strtolower((string)HKCleanings::STATUS_DONE)) {
                if ($this->usesReconciliationPolicy($checkoutDt)) {
                    $toReconcileOnly[] = $hk;
                } else {
                    $toFinalize[] = $hk;
                }
            }
            $this->em->persist($hk);
            $created++;
        }

        $this->em->flush();

        // If any rows were created/updated as DONE during bulkCreate, ensure hktransactions rows exist.
        // markDoneAndCreateTransaction() is idempotent, so this is safe to call.
        foreach ($toFinalize as $hkDone) {
            try {
                $this->markDoneAndCreateTransaction($hkDone);
            } catch (\Throwable $e) {
                // Do not fail bulkCreate for a single ledger issue; keep creating remaining rows.
                // (Logger not injected here; silent fail by design.)
            }
        }

        foreach ($toReconcileOnly as $hkDone) {
            try {
                // Post-cutoff completion suppresses hktransactions inside this
                // method, while still recording doneAt and reconciliation.
                $this->markDoneAndCreateTransaction($hkDone);
            } catch (\Throwable $e) {
                // Reconciliation is best-effort here; callers can safely retry the idempotent sync.
            }
        }

        return [
            'created' => $created,
            'skipped' => $skipped,
            'ledgerCreated' => $ledgerCreated,
        ];
    }

    /**
     * Mark a cleaning as done and create (idempotently) the matching hk_transactions row.
     *
     * Why: hk_transactions is the P&L / reporting ledger for cleanings. Every DONE cleaning must have
     * exactly one hk_transactions row (even if paid/charged are 0), plus separate rows for laundry/salaries.
     *
     * Idempotent: if a transaction already exists linked to this cleaning, it will be returned.
     */
    public function markDoneAndCreateTransaction(HKCleanings $hk): array
    {
        $checkoutDate = method_exists($hk, 'getCheckoutDate') ? $hk->getCheckoutDate() : null;
        if ($checkoutDate instanceof \DateTimeInterface && $this->usesReconciliationPolicy($checkoutDate)) {
            $now = new \DateTimeImmutable('now', new DateTimeZone('America/Cancun'));
            if (method_exists($hk, 'getDoneAt') && method_exists($hk, 'setDoneAt') && empty($hk->getDoneAt())) {
                $hk->setDoneAt($now);
            }
            if (method_exists($hk, 'setStatus')) {
                $hk->setStatus(HKCleanings::STATUS_DONE);
            }

            $this->em->persist($hk);
            $this->em->flush();
            $this->deleteTransactionForCleaning($hk);
            $this->ensureReconcileRowExistsForDoneCleaning($hk);

            return [
                'id' => null,
                'transactionCode' => null,
                'alreadyExisted' => false,
                'transactionSuppressed' => true,
            ];
        }

        // Fast idempotency guard: if the ledger transaction already exists, return before touching/persisting HKCleanings.
        // This avoids Doctrine flush issues in batch status updates for old DONE cleanings.
        $hkId = (int)(method_exists($hk, 'getId') ? ($hk->getId() ?? 0) : 0);
        if ($hkId > 0) {
            try {
                $existingTxId = $this->conn->fetchOne(
                    'SELECT id FROM hktransactions WHERE hk_cleaning_id = :hk_cleaning_id LIMIT 1',
                    ['hk_cleaning_id' => $hkId]
                );
                if ($existingTxId) {
                    $existingTx = $this->em->getRepository(HKTransactions::class)->find((int)$existingTxId);
                    return [
                        'id' => $existingTx instanceof HKTransactions && method_exists($existingTx, 'getId') ? $existingTx->getId() : (int)$existingTxId,
                        'transactionCode' => $existingTx instanceof HKTransactions && method_exists($existingTx, 'getTransactionCode') ? $existingTx->getTransactionCode() : null,
                        'alreadyExisted' => true,
                    ];
                }
            } catch (\Throwable $e) {
                // Continue with normal creation flow if the direct lookup fails.
            }
        }

        // 1) At the very beginning: ensure doneAt is set if missing
        $now = new \DateTimeImmutable('now', new DateTimeZone('America/Cancun'));
        if (
            method_exists($hk, 'getDoneAt') &&
            method_exists($hk, 'setDoneAt') &&
            (empty($hk->getDoneAt()))
        ) {
            $hk->setDoneAt($now);
        }

        // Ensure status is DONE (soft guard; controller already set it)
        if (method_exists($hk, 'getStatus') && method_exists($hk, 'setStatus')) {
            if ($hk->getStatus() !== HKCleanings::STATUS_DONE) {
                $hk->setStatus(HKCleanings::STATUS_DONE);
            }
        }

        // 7) Persist $hk after setting status/doneAt
        $this->em->persist($hk);

        // Ensure a reconcile row exists when a cleaning becomes DONE (idempotent).
        // This supports historical cost snapshots (rate changes over time) without overwriting prior months.
        try {
            $this->ensureReconcileRowExistsForDoneCleaning($hk);
        } catch (\Throwable $e) {
            // Reconcile is best-effort; never block DONE/ledger creation.
        }

        $unit = method_exists($hk, 'getUnit') ? $hk->getUnit() : null;
        if (!$unit instanceof Unit) {
            throw new \RuntimeException('HKCleaning has no Unit; cannot create transaction');
        }

        // Snapshot o2_collected_fee when missing for checkout/owner.
        // We want charged to always reflect what we charged the owner/guest for this cleaning.
        // Rule: checkout + owner -> use Unit.cleaning_fee when hk.o2_collected_fee is NULL/empty.
        try {
            $cleaningTypeSnap = method_exists($hk, 'getCleaningType') ? (string)$hk->getCleaningType() : '';
            $typeLowerSnap = strtolower(trim($cleaningTypeSnap));
            $isOwnerSnap = ($typeLowerSnap === strtolower((string)HKCleanings::TYPE_OWNER));
            $isCheckoutSnap = ($typeLowerSnap === strtolower((string)HKCleanings::TYPE_CHECKOUT));

            if (($isOwnerSnap || $isCheckoutSnap)
                && method_exists($hk, 'getO2CollectedFee')
                && method_exists($hk, 'setO2CollectedFee')
                && method_exists($unit, 'getCleaningFee')
            ) {
                $cur = $hk->getO2CollectedFee();
                if ($cur === null || trim((string)$cur) === '') {
                    $unitFee = $unit->getCleaningFee();
                    if ($unitFee !== null && trim((string)$unitFee) !== '') {
                        $hk->setO2CollectedFee((string)$unitFee);
                        $this->em->persist($hk);
                    }
                }
            }
        } catch (\Throwable $e) {
            // best-effort; never block transaction creation
        }

        // 2) Use checkoutDate for tx date (reporting is by checkout day)
        $date = method_exists($hk, 'getCheckoutDate') ? $hk->getCheckoutDate() : null;
        if (!$date instanceof \DateTimeInterface) {
            throw new \RuntimeException('HKCleaning has no checkout date; cannot create transaction');
        }

        // Normalize to DateTimeImmutable
        $txDateImmutable = $date instanceof \DateTimeImmutable ? $date : \DateTimeImmutable::createFromInterface($date);

        // Always create an HKTransactions row for every cleaning marked done.
        $billTo = '';
        if (method_exists($hk, 'getBillTo')) {
            $billTo = $hk->getBillTo();
        }

        // 5) Idempotency: find an existing tx without relying only on the HKCleanings entity object.
        // In batch/command contexts Doctrine may consider relation objects detached; using the scalar
        // hk_cleaning_id first avoids "Entity ... is not managed" crashes during status updates.
        $txRepo = $this->em->getRepository(HKTransactions::class);
        $existingTx = null;

        if ($hkId > 0) {
            try {
                $existingTxId = $this->conn->fetchOne(
                    'SELECT id FROM hktransactions WHERE hk_cleaning_id = :hk_cleaning_id LIMIT 1',
                    ['hk_cleaning_id' => $hkId]
                );
                if ($existingTxId) {
                    $existingTx = $txRepo->find((int)$existingTxId);
                }
            } catch (\Throwable $e) {
                // Fall back to ORM relation checks below.
            }
        }

        // Fast-path: check inverse/bidirectional relation if present on HKCleanings
        if (!$existingTx && method_exists($hk, 'getHkTransaction')) {
            $maybeTx = $hk->getHkTransaction();
            if ($maybeTx instanceof HKTransactions) {
                $existingTx = $maybeTx;
            }
        }

        // Final fallback: repo lookup by relation only when scalar lookup did not find anything.
        if (!$existingTx) {
            $existingTx = $txRepo->findOneBy(['hkCleaning' => $hk]);
        }
        if ($existingTx) {
            return [
                'id' => method_exists($existingTx, 'getId') ? $existingTx->getId() : null,
                'transactionCode' => method_exists($existingTx, 'getTransactionCode') ? $existingTx->getTransactionCode() : null,
                'alreadyExisted' => true,
            ];
        }

        $city = method_exists($hk, 'getCity') ? (string)$hk->getCity() : (method_exists($unit, 'getCity') ? (string)$unit->getCity() : '');
        $dateYmd = $txDateImmutable->format('Y-m-d');

        $cleaningType = method_exists($hk, 'getCleaningType') ? (string)$hk->getCleaningType() : '';
        $typeLower = strtolower(trim($cleaningType));

        $isOwner = ($typeLower === strtolower((string)HKCleanings::TYPE_OWNER));
        $isCheckout = ($typeLower === strtolower((string)HKCleanings::TYPE_CHECKOUT));
        $isRedo = ($typeLower === 'redo') || (\defined(HKCleanings::class . '::TYPE_REDO') && $cleaningType === HKCleanings::TYPE_REDO);

        // 3) Compute paid as cleaning_cost + laundry_cost (numeric, 2-decimal string)
        $cleaningCost = 0.0;
        if (method_exists($hk, 'getCleaningCost')) {
            $ccost = $hk->getCleaningCost();
            if ($ccost !== null && $ccost !== '') {
                $cleaningCost = (float)$ccost;
            } else {
                $resolved = $this->rateResolver->resolveAmountForDateStr((int)$unit->getId(), $city, $dateYmd);
                if ($resolved !== null && $resolved !== '') {
                    $cleaningCost = (float)$resolved;
                }
            }
        }
        $laundryCost = 0.0;
        if (method_exists($hk, 'getLaundryCost')) {
            $lc = $hk->getLaundryCost();
            if ($lc !== null && $lc !== '') {
                $laundryCost = (float)$lc;
            }
        }
        $paidSum = $cleaningCost + $laundryCost;
        $paidStr = number_format($paidSum, 2, '.', '');

        // 4) Compute charged as o2_collected_fee (2-decimal string)
        // (Snapshot rule above should have filled it for checkout/owner when possible.)
        $chargedVal = null;
        if (method_exists($hk, 'getO2CollectedFee')) {
            $collected = $hk->getO2CollectedFee();
            if ($collected !== null && trim((string)$collected) !== '') {
                $chargedVal = (float)$collected;
            }
        }
        if ($chargedVal === null && method_exists($unit, 'getCleaningFee')) {
            $ufee = $unit->getCleaningFee();
            if ($ufee !== null && trim((string)$ufee) !== '') {
                $chargedVal = (float)$ufee;
            }
        }
        if ($chargedVal === null) {
            $chargedVal = 0.0;
        }
        $chargedStr = number_format((float)$chargedVal, 2, '.', '');

        $tx = new HKTransactions();
        if (method_exists($tx, 'setDate')) {
            $tx->setDate($txDateImmutable);
        }
        if (method_exists($tx, 'setUnit')) {
            $tx->setUnit($unit);
        }
        if (method_exists($tx, 'setCity')) {
            $tx->setCity($city);
        }

        $catRepo = $this->em->getRepository(TransactionCategory::class);

        if ($isCheckout) {
            // Prefer fixed category id=7 for checkout cleanings
            $cat = $catRepo->find(7);
            if (!$cat) {
                $cat = $catRepo->findOneBy(['name' => 'Limpieza']);
                if (!$cat) {
                    $cat = $catRepo->createQueryBuilder('c')
                        ->where('LOWER(c.name) = :n')
                        ->setParameter('n', 'limpieza')
                        ->setMaxResults(1)
                        ->getQuery()
                        ->getOneOrNullResult();
                }
            }
            if (!$cat) {
                $cat = new TransactionCategory();
                if (method_exists($cat, 'setName')) {
                    $cat->setName('Limpieza');
                }
                $this->em->persist($cat);
            }
        } else {
            // Prefer fixed category id=8 for non-checkout cleanings
            $cat = $catRepo->find(8);
            if (!$cat) {
                $cat = $catRepo->findOneBy(['name' => 'Limpieza_extra']);
                if (!$cat) {
                    $cat = $catRepo->createQueryBuilder('c')
                        ->where('LOWER(c.name) = :n')
                        ->setParameter('n', 'limpieza_extra')
                        ->setMaxResults(1)
                        ->getQuery()
                        ->getOneOrNullResult();
                }
            }
            if (!$cat) {
                $cat = new TransactionCategory();
                if (method_exists($cat, 'setName')) {
                    $cat->setName('Limpieza_extra');
                }
                $this->em->persist($cat);
            }
        }
        if (method_exists($tx, 'setCategory')) { $tx->setCategory($cat); }

        // allocation_target = who we charge (Client/Owners2/Guest/Housekeepers)
        // cost_centre = internal accounting bucket (HK_Playa / HK_Tulum / HK_General)

        // 1) Who we charge
        if (method_exists($tx, 'setAllocationTarget')) {
            $billToNorm = strtoupper(trim((string) $billTo));
            if ($billToNorm === '') {
                $billToNorm = 'OWNERS2';
            }
            if ($billToNorm === 'CLIENT') {
                $tx->setAllocationTarget('Client');
            } elseif ($billToNorm === 'OWNERS2') {
                $tx->setAllocationTarget('Owners2');
            } elseif ($billToNorm === 'GUEST') {
                $tx->setAllocationTarget('Guest');
            } elseif ($billToNorm === 'HOUSEKEEPERS') {
                $tx->setAllocationTarget('Housekeepers');
            } else {
                // Fallback: keep a readable value
                $tx->setAllocationTarget($billToNorm !== '' ? $billToNorm : 'Client');
            }
        }

        // 2) Where it is recorded internally
        $cc = null;
        if (method_exists($hk, 'getCostCentre')) {
            $cc = $hk->getCostCentre();
        }

        // Canonical values: HK_Playa | HK_Tulum | HK_General
        // Backward-compatible inputs: housekeepers_playa | housekeepers_tulum | general
        $ccNorm = trim((string) ($cc ?? ''));
        if ($ccNorm !== '') {
            $lc = strtolower($ccNorm);
            if ($lc === 'housekeepers_playa') {
                $ccNorm = HKCleanings::COST_CENTRE_HK_PLAYA;
            } elseif ($lc === 'housekeepers_tulum') {
                $ccNorm = HKCleanings::COST_CENTRE_HK_TULUM;
            } elseif ($lc === 'general') {
                $ccNorm = HKCleanings::COST_CENTRE_GENERAL;
            }
        }

        if ($ccNorm === '') {
            $cityNorm = strtolower(trim((string) $city));
            if (str_contains($cityNorm, 'tulum')) {
                $ccNorm = HKCleanings::COST_CENTRE_HK_TULUM;
            } elseif (str_contains($cityNorm, 'playa')) {
                $ccNorm = HKCleanings::COST_CENTRE_HK_PLAYA;
            } else {
                $ccNorm = HKCleanings::COST_CENTRE_GENERAL;
            }
        }

        if (method_exists($tx, 'setCostCentre')) {
            $tx->setCostCentre($ccNorm);
        }

        if (method_exists($tx, 'setDescription')) {
            // Keep it simple and auditable: description mirrors hk_cleanings.cleaning_type
            $tx->setDescription($cleaningType);
        }
        if (method_exists($tx, 'setPaid')) {
            $tx->setPaid($paidStr);
        }
        if (method_exists($tx, 'setCharged')) {
            $tx->setCharged($chargedStr);
        }
        // 6) Set notes if available
        if (method_exists($tx, 'setNotes')) {
            $notesVal = null;
            if (method_exists($hk, 'getNotes')) {
                $notesVal = $hk->getNotes();
            }
            $tx->setNotes($notesVal);
        }
        if (method_exists($tx, 'generateTransactionCode')) {
            $tx->generateTransactionCode();
        }
        // 5) Always setHkCleaning
        $tx->setHkCleaning($hk);

        $this->em->persist($tx);
        $this->em->flush();

        return [
            'id' => method_exists($tx, 'getId') ? $tx->getId() : null,
            'transactionCode' => method_exists($tx, 'getTransactionCode') ? $tx->getTransactionCode() : null,
            'alreadyExisted' => false,
        ];
    }

    public function completionEmployee(HKCleanings $hk, ?Employee $fallback = null, ?User $actor = null): ?Employee
    {
        if ($actor && !$actor->isAdmin() && $actor->getEmployee()) return $actor->getEmployee();
        return ($this->checkoutDefaults ?? new CheckoutCleaningDefaults($this->em))->resolve($hk, $fallback);
    }

    private function recordCompletion(HKCleanings $hk, ?Employee $employee, ?User $actor): void
    {
        $employee = $this->completionEmployee($hk, $employee, $actor);
        if (($actor && !$actor->isAdmin() && $actor->getEmployee()) || in_array(strtolower(trim($hk->getCleaningType())), ['checkout', 'owner'], true) || $hk->getDoneByEmployee() === null) {
            $hk->setDoneByEmployee($employee);
        }
        $now = new \DateTimeImmutable('now', new DateTimeZone('UTC'));
        $hk->setDoneAt($now->setTimezone(new DateTimeZone('America/Cancun')));
        $hk->setDoneByUser($actor);
        $hk->setCompletionRecordedAt($actor ? $now : null);
    }

    /**
     * Complete a cleaning through an explicit user action.
     *
     * Booking synchronization must never call this method. The optional employee
     * remains the performer for other cleaning types. Normal checkouts use city
     * defaults; the separate User is always the authenticated completion actor.
     */
    public function completeCleaning(HKCleanings $hk, ?Employee $completedBy = null, ?User $actor = null, ?bool $newCompletion = null): array
    {
        $newCompletion ??= $hk->getStatus() !== HKCleanings::STATUS_DONE;
        if ($newCompletion) $this->recordCompletion($hk, $completedBy, $actor);
        if ($hk->getDoneAt() === null) {
            $hk->setDoneAt(new \DateTimeImmutable('now', new DateTimeZone('America/Cancun')));
        }
        $hk->setStatus(HKCleanings::STATUS_DONE);

        // Persist the audit fields before downstream accounting/reconciliation.
        // This also covers the legacy idempotency path that can return early when
        // a linked transaction already exists.
        $this->em->persist($hk);
        $this->em->flush();

        return $this->markDoneAndCreateTransaction($hk);
    }

    /**
     * Ensure there is NO hk_transactions row linked to this cleaning.
     *
     * Used when a cleaning is cancelled or otherwise not DONE.
     * Idempotent: if no row exists, does nothing.
     */
    public function deleteTransactionForCleaning(HKCleanings $hk): void
    {
        $txRepo = $this->em->getRepository(HKTransactions::class);

        $existingTx = null;
        $hkId = (int)(method_exists($hk, 'getId') ? ($hk->getId() ?? 0) : 0);

        if ($hkId > 0) {
            try {
                $existingTxId = $this->conn->fetchOne(
                    'SELECT id FROM hktransactions WHERE hk_cleaning_id = :hk_cleaning_id LIMIT 1',
                    ['hk_cleaning_id' => $hkId]
                );
                if ($existingTxId) {
                    $existingTx = $txRepo->find((int)$existingTxId);
                }
            } catch (\Throwable $e) {
                // Fall back to ORM relation checks below.
            }
        }

        // Fast-path: check inverse/bidirectional relation if present on HKCleanings
        if (!$existingTx && method_exists($hk, 'getHkTransaction')) {
            $maybeTx = $hk->getHkTransaction();
            if ($maybeTx instanceof HKTransactions) {
                $existingTx = $maybeTx;
            }
        }

        // Final fallback: repo lookup by relation only when scalar lookup did not find anything.
        if (!$existingTx) {
            $existingTx = $txRepo->findOneBy(['hkCleaning' => $hk]);
        }

        if (!$existingTx instanceof HKTransactions) {
            return;
        }

        // Best-effort: clear owning-side relation if setter exists
        if (method_exists($hk, 'setHkTransaction')) {
            try {
                $hk->setHkTransaction(null);
                $this->em->persist($hk);
            } catch (\Throwable $e) {
                // ignore
            }
        }

        $this->em->remove($existingTx);
        $this->em->flush();
    }

    /**
     * Sync hk_transactions row for a cleaning based on its current status.
     *
     * - If status is DONE: ensure exactly one hk_transactions row exists.
     * - Otherwise (cancelled/pending/etc): ensure zero hk_transactions rows exist.
     */
    public function syncTransactionForCleaningStatus(HKCleanings $hk): void
    {
        $status = '';
        if (method_exists($hk, 'getStatus')) {
            $status = strtolower(trim((string)($hk->getStatus() ?? '')));
        }

        $done = strtolower((string)HKCleanings::STATUS_DONE);

        if ($status === $done) {
            // Idempotent
            $this->markDoneAndCreateTransaction($hk);
            return;
        }

        // Not done => ensure no ledger row
        $this->deleteTransactionForCleaning($hk);
    }

    /**
     * Save or update a checklist draft for a cleaning (no submission).
     *
     * Responsibilities:
     * - Upsert HKCleaningChecklist row (by cleaning_id)
     * - Persist checklist_data, checklist_version (if supported), cleaner, notes, has_issues
     * - Set updated_at on every save
     * - Optionally upload files and create HKCleaningChecklistFile rows (appended)
     * - DOES NOT set submitted_at
     */
    public function saveChecklistDraft(
        HKCleanings $hk,
        Employee $cleaner,
        array $checklistData,
        ?string $notes,
        ?string $checklistVersion = null,
        array $files = []
    ): array {
        $unit = method_exists($hk, 'getUnit') ? $hk->getUnit() : null;
        if (!$unit instanceof Unit) {
            throw new BadRequestHttpException('Cleaning has no unit; cannot save checklist.');
        }

        // Derive hasIssues flag: notes present OR any checklist item explicitly signals an issue
        $hasIssues = false;
        if ($notes !== null && trim($notes) !== '') {
            $hasIssues = true;
        } else {
            foreach ($checklistData as $item) {
                if (is_array($item) && array_key_exists('hasIssue', $item) && $item['hasIssue']) {
                    $hasIssues = true;
                    break;
                }
            }
        }

        $now = new \DateTimeImmutable('now', new DateTimeZone('UTC'));
        $cleaningId = (int)(method_exists($hk, 'getId') ? $hk->getId() : 0);
        if ($cleaningId <= 0) {
            throw new BadRequestHttpException('Invalid cleaning id; cannot save checklist.');
        }

        // Upsert by cleaning_id
        $repo = $this->em->getRepository(HKCleaningChecklist::class);
        $checklist = $repo->findOneBy(['cleaningId' => $cleaningId]);
        $isNew = false;
        if (!$checklist instanceof HKCleaningChecklist) {
            $checklist = new HKCleaningChecklist();
            $checklist->setCleaningId($cleaningId);
            $isNew = true;
        }

        // Who submitted/saved the checklist
        if (method_exists($checklist, 'setCleaner')) {
            $checklist->setCleaner($cleaner);
        }

        // Payload
        if (method_exists($checklist, 'setChecklistData')) {
            $checklist->setChecklistData($checklistData);
        }
        if ($checklistVersion !== null && $checklistVersion !== '' && method_exists($checklist, 'setChecklistVersion')) {
            $checklist->setChecklistVersion($checklistVersion);
        }

        // Notes (renamed field)
        if (method_exists($checklist, 'setCleaningNotes')) {
            $checklist->setCleaningNotes($notes);
        }

        if (method_exists($checklist, 'setHasIssues')) {
            $checklist->setHasIssues($hasIssues);
        }

        // updated_at always bumps
        if (method_exists($checklist, 'setUpdatedAt')) {
            $checklist->setUpdatedAt($now);
        }

        // IMPORTANT: do not touch submitted_at here (draft save)

        $this->em->persist($checklist);
        $this->em->flush(); // ensure checklist has an ID for file uploads

        $checklistId = (int)(method_exists($checklist, 'getId') ? $checklist->getId() : 0);
        $unitId = method_exists($unit, 'getId') ? (int)$unit->getId() : 0;

        // Optionally upload files and append HKCleaningChecklistFile rows
        $fileCount = 0;
        foreach ($files as $file) {
            if (!$file instanceof UploadedFile) {
                continue;
            }

            $url = $this->documentUploadService->uploadForChecklist(
                $unitId,
                $checklistId,
                $file,
                null,
                $file->getMimeType() ?: null,
                $file->getClientOriginalName() ?: null
            );

            $fileEntity = new HKCleaningChecklistFile();
            $fileEntity->setChecklist($checklist);
            $fileEntity->setPath($url);
            $fileEntity->setFilename($file->getClientOriginalName() ?: null);
            $fileEntity->setMimeType($file->getMimeType() ?: null);
            $fileEntity->setSize($file->getSize() ?: null);
            $fileEntity->setUploadedAt($now);

            $this->em->persist($fileEntity);
            $fileCount++;
        }

        if ($fileCount > 0) {
            $this->em->flush();
        }

        return [
            'checklistId' => $checklistId,
            'fileCount'   => $fileCount,
            'hasIssues'   => $hasIssues,
            'isNew'       => $isNew,
            'submittedAt' => method_exists($checklist, 'getSubmittedAt') ? $checklist->getSubmittedAt() : null,
        ];
    }

    /**
     * Return the latest checklist state for a given cleaning.
     *
     * Shape:
     *  - checklistId: int|null
     *  - cleanerId: int|null
     *  - submittedAt: \DateTimeImmutable|null
     *  - updatedAt: \DateTimeImmutable|null
     *  - hasDraft: bool (true when a checklist exists and submitted_at IS NULL)
     *  - checklistData: array
     *  - notes: string|null
     */
    public function getChecklistState(HKCleanings $hk): array
    {
        $cleaningId = (int) (method_exists($hk, 'getId') ? $hk->getId() : 0);
        if ($cleaningId <= 0) {
            throw new BadRequestHttpException('Invalid cleaning id; cannot load checklist state.');
        }

        $conn = $this->em->getConnection();

        // Fetch latest checklist row for this cleaning. Prefer updated_at when present.
        $sql = "\n" .
            "SELECT id, cleaner_id, submitted_at, checklist_data, cleaning_notes, updated_at\n" .
            "FROM hk_cleaning_checklist\n" .
            "WHERE cleaning_id = :cid\n" .
            "ORDER BY COALESCE(updated_at, submitted_at) DESC, id DESC\n" .
            "LIMIT 1";

        $row = $conn->fetchAssociative($sql, ['cid' => $cleaningId]);

        if (!$row) {
            return [
                'checklistId'   => null,
                'cleanerId'     => null,
                'submittedAt'   => null,
                'updatedAt'     => null,
                'hasDraft'      => false,
                'checklistData' => [],
                'notes'         => null,
            ];
        }

        $checklistId = isset($row['id']) ? (int) $row['id'] : null;
        $cleanerId = isset($row['cleaner_id']) ? (int) $row['cleaner_id'] : null;

        $tz = new DateTimeZone('UTC');

        $submittedAtRaw = $row['submitted_at'] ?? null;
        $submittedAt = null;
        if ($submittedAtRaw !== null && $submittedAtRaw !== '') {
            try {
                if ($submittedAtRaw instanceof \DateTimeInterface) {
                    $submittedAt = \DateTimeImmutable::createFromInterface($submittedAtRaw)
                        ->setTimezone($tz);
                } else {
                    $submittedAt = new \DateTimeImmutable((string) $submittedAtRaw, $tz);
                }
            } catch (\Throwable $e) {
                $submittedAt = null;
            }
        }

        $updatedAtRaw = $row['updated_at'] ?? null;
        $updatedAt = null;
        if ($updatedAtRaw !== null && $updatedAtRaw !== '') {
            try {
                if ($updatedAtRaw instanceof \DateTimeInterface) {
                    $updatedAt = \DateTimeImmutable::createFromInterface($updatedAtRaw)
                        ->setTimezone($tz);
                } else {
                    $updatedAt = new \DateTimeImmutable((string) $updatedAtRaw, $tz);
                }
            } catch (\Throwable $e) {
                $updatedAt = null;
            }
        }

        $hasDraft = ($submittedAt === null);

        $dataRaw = $row['checklist_data'] ?? null;
        $checklistData = [];
        if (is_array($dataRaw)) {
            $checklistData = $dataRaw;
        } elseif (is_string($dataRaw) && trim($dataRaw) !== '') {
            $decoded = json_decode($dataRaw, true);
            if (is_array($decoded)) {
                $checklistData = $decoded;
            }
        }

        $notes = $row['cleaning_notes'] ?? null;
        if ($notes !== null) {
            $notes = (string) $notes;
        }

        return [
            'checklistId'   => $checklistId,
            'cleanerId'     => $cleanerId,
            'submittedAt'   => $submittedAt,
            'updatedAt'     => $updatedAt,
            'hasDraft'      => $hasDraft,
            'checklistData' => $checklistData,
            'notes'         => $notes,
        ];
    }

    /**
     * Complete a cleaning with a checklist + optional files.
     *
     * Responsibilities:
     * - Create HKCleaningChecklist row
     * - Upload checklist files (via DocumentUploadService::uploadForChecklist)
     * - Create HKCleaningChecklistFile rows
     * - Update HKCleanings: doneByEmployee, doneAt, status=done
     * - Create HKTransactions row (via markDoneAndCreateTransaction)
     *
     * @param HKCleanings $hk               The cleaning being completed
     * @param Employee    $cleaner          The employee who completed the cleaning
     * @param array       $checklistData    Structured checklist payload (already validated at controller)
     * @param string|null $notes            Optional free-text notes from the cleaner
     * @param UploadedFile[] $files         Uploaded image files (can be empty)
     */
    public function completeWithChecklist(
        HKCleanings $hk,
        Employee $cleaner,
        array $checklistData,
        ?string $notes,
        array $files = [],
        ?User $actor = null,
    ): array {
        $unit = method_exists($hk, 'getUnit') ? $hk->getUnit() : null;
        if (!$unit instanceof Unit) {
            throw new BadRequestHttpException('Cleaning has no unit; cannot complete.');
        }

        $newCompletion = $hk->getStatus() !== HKCleanings::STATUS_DONE;
        $performedBy = $newCompletion ? $this->completionEmployee($hk, $cleaner, $actor) : $hk->getDoneByEmployee();

        // Derive hasIssues flag: notes present OR any checklist item explicitly signals an issue
        $hasIssues = false;
        if ($notes !== null && trim($notes) !== '') {
            $hasIssues = true;
        } else {
            foreach ($checklistData as $item) {
                if (is_array($item) && array_key_exists('hasIssue', $item) && $item['hasIssue']) {
                    $hasIssues = true;
                    break;
                }
            }
        }

        $now = new \DateTimeImmutable('now', new DateTimeZone('UTC'));

        // Upsert checklist entity: if a draft exists for this cleaning (submitted_at IS NULL), update it.
        // Otherwise, create a new checklist row.
        $cleaningId = (int) $hk->getId();
        $repo = $this->em->getRepository(HKCleaningChecklist::class);

        // Prefer an existing draft row for this cleaning.
        $checklist = $repo->findOneBy(['cleaningId' => $cleaningId, 'submittedAt' => null]);

        // If there is no explicit draft row, fall back to the latest row for this cleaning.
        // If the latest is already submitted, we will create a new one (historical submissions).
        if (!$checklist instanceof HKCleaningChecklist) {
            $checklist = $repo->findOneBy(['cleaningId' => $cleaningId], ['updatedAt' => 'DESC', 'id' => 'DESC']);
            if ($checklist instanceof HKCleaningChecklist && method_exists($checklist, 'getSubmittedAt')) {
                $prevSubmitted = $checklist->getSubmittedAt();
                if ($prevSubmitted instanceof \DateTimeInterface) {
                    $checklist = null;
                }
            }
        }

        $isNewChecklist = false;
        if (!$checklist instanceof HKCleaningChecklist) {
            $checklist = new HKCleaningChecklist();
            $checklist->setCleaningId($cleaningId);
            $isNewChecklist = true;
        }

        // Who submitted/saved the checklist
        if (method_exists($checklist, 'setCleaner')) {
            $checklist->setCleaner($cleaner);
        }

        // Payload
        if (method_exists($checklist, 'setChecklistData')) {
            $checklist->setChecklistData($checklistData);
        }
        if (method_exists($checklist, 'setCleaningNotes')) {
            $checklist->setCleaningNotes($notes);
        }
        if (method_exists($checklist, 'setHasIssues')) {
            $checklist->setHasIssues($hasIssues);
        }

        // Mark submission timestamps
        if (method_exists($checklist, 'setSubmittedAt')) {
            $checklist->setSubmittedAt($now);
        }
        if (method_exists($checklist, 'setUpdatedAt')) {
            $checklist->setUpdatedAt($now);
        }

        $this->em->persist($checklist);
        $this->em->flush(); // ensure checklist has an ID for file uploads

        $checklistId = (int)$checklist->getId();
        $unitId = method_exists($unit, 'getId') ? (int)$unit->getId() : 0;

        // Upload files and create HKCleaningChecklistFile rows
        $fileCount = 0;
        foreach ($files as $file) {
            if (!$file instanceof UploadedFile) {
                continue;
            }

            $url = $this->documentUploadService->uploadForChecklist(
                $unitId,
                $checklistId,
                $file,
                null,
                $file->getMimeType() ?: null,
                $file->getClientOriginalName() ?: null
            );

            $fileEntity = new HKCleaningChecklistFile();
            $fileEntity->setChecklist($checklist);
            $fileEntity->setPath($url);
            $fileEntity->setFilename($file->getClientOriginalName() ?: null);
            $fileEntity->setMimeType($file->getMimeType() ?: null);
            $fileEntity->setSize($file->getSize() ?: null);
            $fileEntity->setUploadedAt($now);

            $this->em->persist($fileEntity);
            $fileCount++;
        }

        // Update HKCleaning with doneBy + doneAt + status DONE
        if ($newCompletion) {
            $hk->setDoneByEmployee($performedBy);
            $hk->setDoneAt($now->setTimezone(new DateTimeZone('America/Cancun')));
            $hk->setDoneByUser($actor);
            $hk->setCompletionRecordedAt($actor ? $now : null);
        }
        if (method_exists($hk, 'setStatus')) {
            $hk->setStatus(HKCleanings::STATUS_DONE);
        }

        $this->em->persist($hk);
        $this->em->flush();

        // Create or reuse the HK transaction
        $txInfo = $this->markDoneAndCreateTransaction($hk);

        return [
            'checklistId' => $checklistId,
            'fileCount'   => $fileCount,
            'hasIssues'   => $hasIssues,
            'isNew'       => $isNewChecklist,
            'transaction' => $txInfo,
        ];
    }

    /**
     * Create (idempotently) a hk_cleanings_reconcile row for a DONE cleaning.
     *
     * Current design:
     * - We keep reconciliation rows for Tulum and Playa del Carmen.
     * - One reconcile row per hk_cleanings row (unique by hk_cleaning_id).
     * - This table is a historical snapshot store (rates can change over time).
     */
    private function ensureReconcileRowExistsForDoneCleaning(HKCleanings $hk): void
    {
        if (!method_exists($hk, 'getId')) {
            return;
        }
        $hkId = (int)($hk->getId() ?? 0);
        if ($hkId <= 0) {
            return;
        }

        $unit = method_exists($hk, 'getUnit') ? $hk->getUnit() : null;
        if (!$unit instanceof Unit) {
            return;
        }

        $checkout = method_exists($hk, 'getCheckoutDate') ? $hk->getCheckoutDate() : null;
        if (!$checkout instanceof \DateTimeInterface) {
            return; // checkout_date required
        }
        $checkoutDt = $checkout instanceof \DateTimeImmutable ? $checkout : \DateTimeImmutable::createFromInterface($checkout);

        $city = method_exists($hk, 'getCity') ? (string)($hk->getCity() ?? '') : '';
        if ($city === '' && method_exists($unit, 'getCity')) {
            $city = (string)($unit->getCity() ?? '');
        }

        $city = $this->normalizeCity($city);
        if (!in_array($city, ['Tulum', 'Playa del Carmen'], true)) {
            return;
        }

        $reportMonth = $checkoutDt->format('Y-m');
        $serviceDate = $checkoutDt->format('Y-m-d');

        // Snapshot values
        $cleaningCostStr = null;
        if (method_exists($hk, 'getCleaningCost')) {
            $cc = $hk->getCleaningCost();
            if ($cc !== null && trim((string)$cc) !== '') {
                $cleaningCostStr = number_format((float)$cc, 2, '.', '');
            }
        }
        if (($cleaningCostStr === null || $cleaningCostStr === '') && method_exists($unit, 'getId')) {
            try {
                $resolved = $this->rateResolver->resolveAmountForDateStr((int)$unit->getId(), $city, $serviceDate);
                if ($resolved !== null && trim((string)$resolved) !== '') {
                    $cleaningCostStr = number_format((float)$resolved, 2, '.', '');
                }
            } catch (\Throwable) {
                // ignore
            }
        }
        if ($cleaningCostStr === null || $cleaningCostStr === '') {
            $cleaningCostStr = '0.00';
        }

        $laundryCostStr = '0.00';
        if (method_exists($hk, 'getLaundryCost')) {
            $lc = $hk->getLaundryCost();
            if ($lc !== null && trim((string)$lc) !== '') {
                $laundryCostStr = number_format((float)$lc, 2, '.', '');
            }
        }

        $realTotalStr = number_format(((float)$cleaningCostStr) + ((float)$laundryCostStr), 2, '.', '');

        // Notes: keep notes ONLY in reconcile (do not store into hk_cleanings).
        // Some schemas may not have hk_cleanings.notes; so we default to NULL.
        $notes = null;

        // Preserve snapshot costs, but keep booking-derived metadata synchronized.
        try {
            $exists = $this->conn->fetchOne(
                'SELECT 1 FROM hk_cleanings_reconcile WHERE hk_cleaning_id = :cid LIMIT 1',
                ['cid' => $hkId]
            );
            if ($exists) {
                $this->conn->executeStatement(
                    'UPDATE hk_cleanings_reconcile SET unit_id = :unit_id, city = :city, report_month = :report_month, service_date = :service_date, updated_at = NOW() WHERE hk_cleaning_id = :cid AND (unit_id <> :unit_id OR city <> :city OR report_month <> :report_month OR service_date <> :service_date)',
                    [
                        'unit_id' => (int)$unit->getId(),
                        'city' => $city,
                        'report_month' => $reportMonth,
                        'service_date' => $serviceDate,
                        'cid' => $hkId,
                    ],
                );
                return;
            }
        } catch (\Throwable) {
            // If table doesn't exist or query fails, abort silently.
            return;
        }

        // Insert a minimal reconcile row.
        // IMPORTANT: We do NOT overwrite existing rows; this is a snapshot starter row.
        try {
            $this->conn->executeStatement(
                'INSERT INTO hk_cleanings_reconcile
                    (unit_id, city, report_month, service_date, cleaning_cost, real_cleaning_cost, laundry_cost, notes, created_at, updated_at, hk_cleaning_id)
                 VALUES
                    (:unit_id, :city, :report_month, :service_date, :cleaning_cost, :real_cleaning_cost, :laundry_cost, :notes, NOW(), NOW(), :hk_cleaning_id)',
                [
                    'unit_id' => (int)$unit->getId(),
                    'city' => $city,
                    'report_month' => $reportMonth,
                    'service_date' => $serviceDate,
                    'cleaning_cost' => (float)$cleaningCostStr,
                    'real_cleaning_cost' => (float)$realTotalStr,
                    'laundry_cost' => (float)$laundryCostStr,
                    'notes' => ($notes !== null && trim((string)$notes) !== '' ? trim((string)$notes) : null),
                    'hk_cleaning_id' => $hkId,
                ]
            );
        } catch (\Throwable) {
            // schema mismatch or missing columns: fail silently
            return;
        }
    }

    private function generateTxCode(): string
    {
        $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        $out = 'HK';
        for ($i = 0; $i < 8; $i++) {
            $out .= $alphabet[random_int(0, strlen($alphabet) - 1)];
        }
        return $out;
    }
}

<?php

declare(strict_types=1);

namespace App\Service;

use App\Entity\AirbnbEmailImport;

final readonly class AirbnbReservationInput
{
    private const MONEY = ['room_fee', 'cleaning_fee', 'host_taxes', 'host_service_fee',
        'nightly_rate_adjustment', 'monthly_discount', 'weekly_discount', 'payout'];

    private function __construct(
        public string $listingId,
        public \DateTime $in,
        public \DateTime $out,
        public AirbnbEmailImport $record,
        public bool $preview,
        public bool $recoverLegacy,
        public float $grossNightlyRate,
        public array $audit,
    ) {}

    public static function parse(array $data): self
    {
        $dates = ['booking_date', 'check_in', 'check_out'];
        $counts = ['guests', 'adults', 'children'];
        $strings = ['confirmation_code' => 20, 'guest_name' => 100, 'listing_name' => 255, 'listing_id' => 64];
        $allowed = ['source', 'currency', 'recoverLegacy', 'dryRun', 'dry_run', ...$dates, ...$counts, ...array_keys($strings), ...self::MONEY];
        if (array_diff(array_keys($data), $allowed)) {
            throw new \InvalidArgumentException('Unexpected field.');
        }
        if (($data['source'] ?? null) !== 'Airbnb' || (array_key_exists('currency', $data) && $data['currency'] !== 'MXN')) {
            throw new \InvalidArgumentException('Only Airbnb reservations in MXN are supported.');
        }
        if (array_key_exists('recoverLegacy', $data) && !is_bool($data['recoverLegacy'])) {
            throw new \InvalidArgumentException('recoverLegacy must be a boolean.');
        }
        $flags = array_intersect_key($data, ['dryRun' => true, 'dry_run' => true]);
        if (count($flags) > 1 || ($flags && !is_bool(reset($flags)))) {
            throw new \InvalidArgumentException('Use one boolean dryRun flag.');
        }
        foreach ($strings as $key => $limit) {
            if (!is_string($data[$key] ?? null) || trim($data[$key]) === '' || mb_strlen($data[$key]) > $limit) {
                throw new \InvalidArgumentException("Invalid $key.");
            }
            $data[$key] = trim($data[$key]);
        }
        if (!preg_match('/^HM[A-Z0-9]{7,18}$/D', $data['confirmation_code'])
            || !preg_match('/^[1-9][0-9]*$/D', $data['listing_id'])
            || strcasecmp($data['guest_name'], 'Missing email') === 0) {
            throw new \InvalidArgumentException('Invalid confirmation_code, listing_id or guest_name.');
        }
        foreach ($counts as $key) {
            if (!is_int($data[$key] ?? null) || $data[$key] < 0 || $data[$key] > 2147483647) {
                throw new \InvalidArgumentException("Invalid $key.");
            }
        }
        if (!$data['adults'] || $data['guests'] !== $data['adults'] + $data['children']) {
            throw new \InvalidArgumentException('Inconsistent guest counts.');
        }
        foreach ($dates as $key) {
            $value = $data[$key] ?? null;
            if (!is_string($value) || !preg_match('/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/D', $value)
                || \DateTime::createFromFormat('!Y-m-d', $value)?->format('Y-m-d') !== $value) {
                throw new \InvalidArgumentException("Invalid $key.");
            }
        }
        $in = new \DateTime($data['check_in']);
        $out = new \DateTime($data['check_out']);
        if ($out <= $in || $data['booking_date'] > $data['check_in']) {
            throw new \InvalidArgumentException('Invalid reservation date order.');
        }
        $cents = [];
        foreach (self::MONEY as $key) {
            $value = $data[$key] ?? null;
            if ((!is_int($value) && !is_float($value)) || !is_finite($value)
                || abs($value) > 999999999.99 || round($value, 2) != $value) {
                throw new \InvalidArgumentException("Invalid MXN amount for $key.");
            }
            $cents[$key] = (int) round($value * 100);
        }
        $adjustedRoom = $cents['room_fee'] + $cents['nightly_rate_adjustment']
            + $cents['weekly_discount'] + $cents['monthly_discount'];
        if ($adjustedRoom < 0) {
            throw new \InvalidArgumentException('Adjusted room total cannot be negative.');
        }
        $payout = $cents['payout'];
        unset($cents['payout']);
        if ($cents['room_fee'] <= 0 || $cents['cleaning_fee'] < 0 || $cents['host_taxes'] < 0
            || $cents['host_service_fee'] > 0 || $cents['monthly_discount'] > 0 || $cents['weekly_discount'] > 0
            || $payout <= 0 || array_sum($cents) !== $payout
            || $payout - $cents['host_taxes'] - $cents['host_service_fee'] <= 0) {
            throw new \InvalidArgumentException('Invalid signs, withholding base or payout reconciliation.');
        }
        $financials = AirbnbPayoutCalculator::breakdown(
            $data['payout'], $data['room_fee'], $data['cleaning_fee'], $data['nightly_rate_adjustment'],
            $data['monthly_discount'], $data['weekly_discount'],
        );
        $corrected = $financials['payout'];
        if ($corrected <= 0) {
            throw new \InvalidArgumentException('Corrected payout must be positive.');
        }
        $nights = $in->diff($out)->days;
        $record = (new AirbnbEmailImport())->setSource('Airbnb')->setBookingDate(new \DateTime($data['booking_date']))
            ->setConfirmationCode($data['confirmation_code'])->setGuestName($data['guest_name'])
            ->setGuests($data['guests'])->setListingName($data['listing_name'])
            ->setCheckIn($data['check_in'])->setCheckOut($data['check_out'])
            ->setPayout($corrected)->setCleaningFee($data['cleaning_fee'])
            ->setRoomFee(round($adjustedRoom / 100 / $nights, 2, PHP_ROUND_HALF_UP));
        BookingOrigin::record($record, $data['booking_date']);

        $audit = [
            'listing_id' => $data['listing_id'],
            'adults' => $data['adults'],
            'children' => $data['children'],
            'currency' => 'MXN',
            'room_fee_total' => $data['room_fee'],
            'host_taxes' => $data['host_taxes'],
            'nightly_rate_adjustment' => $data['nightly_rate_adjustment'],
            'monthly_discount' => $data['monthly_discount'],
            'weekly_discount' => $data['weekly_discount'],
            'host_service_fee' => $data['host_service_fee'],
            'airbnb_payout' => $data['payout'],
            'withholding_base' => $financials['withholding_base'],
            'income_tax_withheld' => $financials['income_tax_withheld'],
            'vat_withheld' => $financials['vat_withheld'],
        ];

        return new self(
            $data['listing_id'], $in, $out, $record, $data['dryRun'] ?? $data['dry_run'] ?? false,
            $data['recoverLegacy'] ?? false, round($data['room_fee'] / $nights, 2, PHP_ROUND_HALF_UP),
            $audit,
        );
    }
}

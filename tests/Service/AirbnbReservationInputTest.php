<?php

namespace App\Tests\Service;

use App\Service\AirbnbReservationInput;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class AirbnbReservationInputTest extends TestCase
{
    public static function payload(): array
    {
        return [
            'source' => 'Airbnb', 'booking_date' => '2030-12-01', 'confirmation_code' => 'HM00000000',
            'guest_name' => 'Synthetic Guest', 'listing_id' => '9007199254740993123', 'listing_name' => 'Renamed',
            'guests' => 2, 'adults' => 1, 'children' => 1, 'check_in' => '2030-12-30', 'check_out' => '2031-01-03',
            'host_taxes' => 160, 'host_service_fee' => -170, 'room_fee' => 1000, 'cleaning_fee' => 100,
            'nightly_rate_adjustment' => 0, 'weekly_discount' => -100, 'monthly_discount' => 0, 'payout' => 990,
        ];
    }

    public function testNormalizesOnlyOnceAndPreservesFullDatesAndListingId(): void
    {
        $input = AirbnbReservationInput::parse(['dryRun' => true] + self::payload());
        self::assertTrue($input->preview);
        self::assertSame('9007199254740993123', $input->listingId);
        self::assertSame('2031-01-03', $input->record->getCheckOut());
        self::assertSame(885.0, $input->record->getPayout());
        self::assertSame(225.0, $input->record->getRoomFee());
    }

    public function testAdjustedWeeklyStayUsesEffectiveNightlyRate(): void
    {
        $input = AirbnbReservationInput::parse([
            'check_out' => '2031-01-06', 'room_fee' => 3423, 'cleaning_fee' => 800,
            'host_taxes' => 648.32, 'host_service_fee' => -752.12,
            'nightly_rate_adjustment' => -171.15, 'weekly_discount' => 0, 'payout' => 3948.05,
        ] + self::payload());
        self::assertSame(464.55, $input->record->getRoomFee());
        self::assertSame(3423, $input->audit['room_fee_total']);
        self::assertSame(3522.60, $input->record->getPayout());
    }

    public function testAuditPreservesSignedComponentsAndSeparateRounding(): void
    {
        $input = AirbnbReservationInput::parse([
            'room_fee' => 28058, 'cleaning_fee' => 800, 'host_taxes' => 3943.89,
            'host_service_fee' => -4574.87, 'monthly_discount' => -4208.70,
            'nightly_rate_adjustment' => -100, 'weekly_discount' => 0, 'payout' => 23918.32,
        ] + self::payload());
        self::assertSame(5937.33, $input->record->getRoomFee());
        self::assertSame(-4208.70, $input->audit['monthly_discount']);
        self::assertSame(-100, $input->audit['nightly_rate_adjustment']);
        self::assertSame(24549.30, $input->audit['withholding_base']);
        self::assertSame(613.73, $input->audit['income_tax_withheld']);
        self::assertSame(1963.94, $input->audit['vat_withheld']);
        self::assertSame(21340.65, $input->record->getPayout());
    }

    public function testCleaningFeeOnlyChangesWithholdingAndPayout(): void
    {
        $higherCleaning = AirbnbReservationInput::parse(['cleaning_fee' => 350, 'payout' => 1240] + self::payload());
        self::assertSame(225.0, $higherCleaning->record->getRoomFee());
        self::assertSame(1250.0, $higherCleaning->audit['withholding_base']);
        self::assertSame(1108.75, $higherCleaning->record->getPayout());
    }

    public function testCleaningCannotOffsetNegativeRoomTotal(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        AirbnbReservationInput::parse(['weekly_discount' => -1050, 'payout' => 40] + self::payload());
    }

    public function testZeroAdjustedRoomTotalPreservesGrossAndZeroRate(): void
    {
        $input = AirbnbReservationInput::parse(['weekly_discount' => -1000, 'payout' => 90] + self::payload());
        self::assertSame(0.0, $input->record->getRoomFee());
        self::assertSame(1000, $input->audit['room_fee_total']);
    }

    public static function invalid(): iterable
    {
        yield ['source', 'Other'];
        yield ['guest_name', '   '];
        yield ['confirmation_code', 'invalid'];
        yield ['listing_id', 123];
        yield ['listing_id', '123?token'];
        yield ['guests', 3];
        yield ['adults', 0];
        yield ['children', '1'];
        yield ['check_out', '2030-12-30'];
        yield ['booking_date', '2030-02-29'];
        yield ['check_in', '2031-01-04'];
        yield ['monthly_discount', 10];
        yield ['room_fee', '1000'];
        yield ['cleaning_fee', null];
        yield ['payout', 990.01];
        yield ['payout', 990.001];
        yield ['currency', 'USD'];
        yield ['dryRun', 'true'];
        yield ['dryRun', null];
        yield ['recoverLegacy', 'true'];
        yield ['recoverLegacy', null];
        yield ['preview', true];
    }

    #[DataProvider('invalid')]
    public function testRejectsInvalidData(string $field, mixed $value): void
    {
        $this->expectException(\InvalidArgumentException::class);
        AirbnbReservationInput::parse([$field => $value] + self::payload());
    }
}

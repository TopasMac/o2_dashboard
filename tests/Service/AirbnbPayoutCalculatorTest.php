<?php

namespace App\Tests\Service;

use App\Service\AirbnbEmailPayoutCorrector;
use App\Service\AirbnbPayoutCalculator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class AirbnbPayoutCalculatorTest extends TestCase
{
    public static function payouts(): iterable
    {
        yield 'standard with half-cent rounding' => [4190.98, 3391, 800, 0, 0, 0, 3750.92];
        yield 'standard larger stay' => [10880.15, 10166, 1000, 0, 0, 0, 9707.72];
        yield 'nightly adjustment' => [9556.91, 10009, 800, -1000.9, 0, 0, 8527.06];
        yield 'monthly' => [24018.32, 28058, 800, 0, -4208.7, 0, 21430.15];
        yield 'weekly' => [9500, 10000, 800, 0, 0, -1000, 8471];
        yield 'all signed components' => [9000, 10000, 800, 200, -1500, -500, 8055];
    }

    #[DataProvider('payouts')]
    public function testStructuredPayout(
        float $payout, float $room, float $cleaning, float $adjustment,
        float $monthly, float $weekly, float $expected,
    ): void {
        self::assertSame($expected, AirbnbPayoutCalculator::correctMxnPayout(
            $payout, $room, $cleaning, $adjustment, $monthly, $weekly,
        ));
    }

    public function testLegacyEmailKeepsOriginalWithholdingBase(): void
    {
        $body = <<<'EMAIL'
GUEST PAID
$1,002.07 x 28 nights
TOTAL (MXN)
HOST PAYOUT
28-night room fee $28,058.00
Monthly discount -$4,208.70
Cleaning fee $800.00
YOU EARN $24,018.32
EMAIL;
        self::assertSame(20988.23, (new AirbnbEmailPayoutCorrector())->parse($body)['payout']);
    }
}

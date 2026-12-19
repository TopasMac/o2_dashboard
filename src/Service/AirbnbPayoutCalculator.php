<?php

namespace App\Service;

final class AirbnbPayoutCalculator
{
    private const INCOME_TAX_RATE = 0.025;
    private const VAT_WITHHOLDING_RATE = 0.08;

    // Airbnb's payout already includes the signed adjustments. Apply them only to the base.
    public static function correctMxnPayout(
        float $payout,
        float $roomFeeTotal,
        float $cleaningFee,
        float $nightlyRateAdjustment,
        float $monthlyDiscount,
        float $weeklyDiscount,
    ): float {
        return self::breakdown(
            $payout, $roomFeeTotal, $cleaningFee, $nightlyRateAdjustment, $monthlyDiscount, $weeklyDiscount,
        )['payout'];
    }

    /** @return array{payout: float, withholding_base: float, income_tax_withheld: float, vat_withheld: float} */
    public static function breakdown(
        float $payout,
        float $roomFeeTotal,
        float $cleaningFee,
        float $nightlyRateAdjustment,
        float $monthlyDiscount,
        float $weeklyDiscount,
    ): array {
        $base = $roomFeeTotal + $cleaningFee + $nightlyRateAdjustment + $monthlyDiscount + $weeklyDiscount;
        $incomeTax = round($base * self::INCOME_TAX_RATE, 2, PHP_ROUND_HALF_UP);
        $vat = round($base * self::VAT_WITHHOLDING_RATE, 2, PHP_ROUND_HALF_UP);

        return [
            'payout' => round($payout - $incomeTax - $vat, 2, PHP_ROUND_HALF_UP),
            'withholding_base' => round($base, 2, PHP_ROUND_HALF_UP),
            'income_tax_withheld' => $incomeTax,
            'vat_withheld' => $vat,
        ];
    }
}

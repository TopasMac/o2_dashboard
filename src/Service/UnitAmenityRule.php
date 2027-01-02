<?php

declare(strict_types=1);

namespace App\Service;

use App\Service\PropertyConfiguration\ConfigurationStore;
use App\Service\PropertyPhotos\UnitLayout;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

final class UnitAmenityRule
{
    public const ROOMS = [
        'bedroom'=>'Bedroom', 'studio'=>'Sleeping area', 'living'=>'Living room',
        'bathroom'=>'Bathroom', 'half_bath'=>'Half bathroom', 'laundry'=>'Laundry room',
        'kitchen'=>'Kitchen', 'kitchenette'=>'Kitchenette', 'dining'=>'Dining room',
        'dining_area'=>'Dining area', 'office'=>'Office', 'office_area'=>'Office area',
        'balcony'=>'Balcony', 'terrace'=>'Terrace', 'patio'=>'Patio', 'rooftop'=>'Rooftop',
        'pool'=>'Private pool', 'jacuzzi'=>'Jacuzzi',
    ];

    public static function types(): array
    {
        return ['Studio', ...array_map(fn ($n) => "$n Bdr", range(1, UnitLayout::MAX_BEDROOMS))];
    }

    private static function count(mixed $value, int $min = 1): int
    {
        if (!is_int($value) || $value < $min || $value > 999) {
            throw new BadRequestHttpException("Use whole numbers from $min to 999.");
        }
        return $value;
    }

    public static function validate(array $input): array
    {
        foreach (['rooms'=>array_keys(self::ROOMS), 'types'=>self::types()] as $key=>$allowed) {
            $values = $input[$key] ?? null;
            if (!is_array($values) || !array_is_list($values) || count($values) > count($allowed)
                || array_filter($values, fn ($v) => !in_array($v, $allowed, true))
                || count(array_unique($values)) !== count($values)) {
                throw new BadRequestHttpException('Check rooms and unit types.');
            }
        }
        $classification = array_key_exists('classification', $input) ? $input['classification'] : 'essential';
        if (!in_array($classification, ['essential', 'optional'], true)) {
            throw new BadRequestHttpException('Choose Essential or Optional.');
        }
        $basis = $input['basis'] ?? null;
        $rule = ['classification'=>$classification, 'basis'=>$basis, 'rooms'=>$input['rooms'], 'types'=>$input['types']];
        if ($basis === 'bed') {
            $beds = $input['beds'] ?? null;
            if (!is_array($beds) || array_diff_key($beds, array_flip(ConfigurationStore::BED_TYPES))) {
                throw new BadRequestHttpException('Check bed types.');
            }
            foreach (ConfigurationStore::BED_TYPES as $type) {
                $rule['beds'][$type] = self::count($beds[$type] ?? 0, 0);
            }
            if (!array_sum($rule['beds'])) {
                throw new BadRequestHttpException('Enter a minimum for at least one bed type.');
            }
        } elseif ($basis === 'range') {
            $ranges = $input['ranges'] ?? null;
            if (!is_array($ranges) || !array_is_list($ranges) || !$ranges || count($ranges) > 999) {
                throw new BadRequestHttpException('Enter capacity ranges.');
            }
            $previous = 0;
            foreach ($ranges as $row) {
                $from = self::count($row['from'] ?? null);
                if ($from <= $previous || (!$previous && $from !== 1)) {
                    throw new BadRequestHttpException('Start at one guest and increase each threshold.');
                }
                $rule['ranges'][] = ['from'=>$from, 'qty'=>self::count($row['qty'] ?? null, 0)];
                $previous = $from;
            }
        } elseif (in_array($basis, ['unit','guest','room','dining_seat'], true)) {
            if ($basis === 'dining_seat' && (!$rule['rooms'] || array_diff($rule['rooms'], ['dining','dining_area']))) {
                throw new BadRequestHttpException('Select a dining room or dining area for seat quantities.');
            }
            if ($basis === 'room' && !$rule['rooms']) {
                throw new BadRequestHttpException('Select at least one room.');
            }
            $rule['qty'] = self::count($input['qty'] ?? null);
            if ($basis === 'guest') {
                foreach (['additional', 'minimumTotal'] as $field) {
                    $rule[$field] = array_key_exists($field, $input) ? self::count($input[$field], 0) : 0;
                }
            }
        } else {
            throw new BadRequestHttpException('Choose a minimum calculation.');
        }
        return $rule;
    }
}

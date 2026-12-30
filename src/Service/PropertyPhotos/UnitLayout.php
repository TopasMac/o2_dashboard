<?php

namespace App\Service\PropertyPhotos;

use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

final class UnitLayout
{
    public const MAX_BEDROOMS = 4;
    private const AREAS = ['living','rooftop','laundry'];

    public static function initial(array $source, array $rooms, bool $saved): array
    {
        $counts = array_count_values(array_column($rooms, 'type'));
        $layout = [
            // Existing plans use 1 for a dedicated room and 0 for none.
            'pool' => isset($counts['jacuzzi']) ? 2 : (isset($counts['pool']) ? 1 : null),
            'dining' => isset($counts['dining_area']) ? 2 : (isset($counts['dining']) ? 1 : null),
            'office' => isset($counts['office_area']) ? 2 : (isset($counts['office']) ? 1 : null),
            'bedroom' => isset($counts['studio']) ? 0 : ($counts['bedroom'] ?? null),
            'bathroom' => $counts['bathroom'] ?? (!$saved && isset($source['baths']) && (int)$source['baths'] === 0 ? 0 : null),
            'half_bath' => $counts['half_bath'] ?? null,
            'pax' => isset($source['pax']) && $source['pax'] > 0 ? (int)$source['pax'] : null,
            'cooking' => isset($counts['kitchen']) ? 'kitchen' : (isset($counts['kitchenette']) ? 'kitchenette' : null),
            'outdoor' => isset($counts['balcony'], $counts['terrace']) ? 'both'
                : (isset($counts['balcony']) ? 'balcony' : (isset($counts['terrace']) ? 'terrace' : null)),
        ];
        if (isset($counts['patio'])) $layout['outdoor'] = 'patio';
        foreach (self::AREAS as $code) {
            $layout[$code] = isset($counts[$code]) ? 1 : null;
        }
        return $layout;
    }

    public static function validate(array $layout, array $rooms): void
    {
        $counts = array_count_values(array_column($rooms, 'type'));
        foreach (self::roomCounts($layout) as $code=>$qty) {
            if (($counts[$code] ?? 0) !== $qty) {
                throw new BadRequestHttpException('Room counts do not match the layout.');
            }
        }
    }

    public static function roomCounts(array $layout): array
    {
        $limits = ['bedroom'=>self::MAX_BEDROOMS, 'bathroom'=>50, 'half_bath'=>50, 'pax'=>999] + array_fill_keys(self::AREAS, 1);
        // Older layouts have no assigned parking answer. Parking is never a room.
        if (array_key_exists('parking', $layout)) {
            $limits['parking'] = 1;
        }
        if (array_key_exists('dining_seats', $layout)) {
            $limits['dining_seats'] = empty($layout['dining']) ? 0 : 999;
        }
        $choices = ['pool'=>[0,1,2], 'dining'=>[0,1,2,3], 'office'=>[0,2,1], 'cooking'=>['none','kitchen','kitchenette'], 'outdoor'=>['none','balcony','terrace','both','patio']];
        if (array_diff_key($layout, $limits + $choices) || array_diff_key($limits + $choices, $layout)) {
            throw new BadRequestHttpException('Invalid layout fields.');
        }
        foreach ($layout as $key=>$value) {
            if ($value === null) {
                continue;
            }
            if (isset($limits[$key]) ? !is_int($value) || $value < (int)in_array($key, ['pax','dining_seats'], true) || $value > $limits[$key]
                : !in_array($value, $choices[$key], true)) {
                throw new BadRequestHttpException('Check the property layout values.');
            }
        }
        $expected = [
            'bedroom'=>$layout['bedroom'] ?? 0, 'studio'=>(int)($layout['bedroom'] === 0),
            'bathroom'=>$layout['bathroom'] ?? 0, 'half_bath'=>$layout['half_bath'] ?? 0,
        ];
        $present = array_intersect_key($layout, array_flip(self::AREAS));
        $present['pool'] = $layout['pool'] === 1;
        $present['jacuzzi'] = $layout['pool'] === 2;
        foreach (['office', 'dining'] as $code) {
            $present[$code] = $layout[$code] === 1;
            $present[$code.'_area'] = $layout[$code] === 2 || ($code === 'dining' && $layout[$code] === 3);
        }
        foreach (['kitchen','kitchenette'] as $code) {
            $present[$code] = $layout['cooking'] === $code;
        }
        $present['patio'] = $layout['outdoor'] === 'patio';
        foreach (['balcony','terrace'] as $code) {
            $present[$code] = in_array($layout['outdoor'], [$code,'both'], true);
        }
        return $expected + array_map('intval', $present);
    }
}

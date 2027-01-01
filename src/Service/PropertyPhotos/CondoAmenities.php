<?php

namespace App\Service\PropertyPhotos;

use Doctrine\DBAL\Connection;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final class CondoAmenities
{
    public const NAMES = [
        'pool'=>'Pool', 'rooftopPool'=>'Rooftop Pool', 'work'=>'Working Area',
        'gym'=>'Gym', 'kids'=>"Kids' Club", 'spa'=>'Spa', 'parking'=>'Parking',
        'security'=>'Security', 'frontDesk'=>'Front Desk', 'elevator'=>'Elevator', 'laundryRoom'=>'Laundry Room',
        'exterior'=>'Exterior', 'gameRoom'=>'Game Room', 'garage'=>'Garage', 'hotTub'=>'Hot Tub',
        'movieTheater'=>'Movie Theater', 'rooftop'=>'Rooftop', 'patio'=>'Patio',
    ];

    public static function read(Connection $db, int $id): array
    {
        $row = $db->fetchAssociative('SELECT revision, settings FROM condo_amenities WHERE condo_id=?', [$id]);
        $settings = $row ? json_decode($row['settings'], true, 4, JSON_THROW_ON_ERROR) : [];
        $notes = $settings['_notes'] ?? [];
        unset($settings['_notes']);
        return ['revision'=>(int) ($row['revision'] ?? 0),
            'amenities'=>$settings, 'amenityNotes'=>$notes];
    }

    public static function save(Connection $db, int $id, array $input): array
    {
        $settings = self::validateSettings($input);
        return $db->transactional(function () use ($db, $id, $settings, $input) {
            if (!$db->fetchOne('SELECT 1 FROM condo_amenities WHERE condo_id=?',[$id])) {
                $db->insert('condo_amenities',['condo_id'=>$id,'revision'=>0,'settings'=>'{}']);
            }
            $notes = $input['amenityNotes'] ?? self::read($db, $id)['amenityNotes'];
            $settings = self::withNotes($settings, $notes);
            $count = $db->executeStatement('UPDATE condo_amenities SET settings=?, revision=revision+1
                WHERE condo_id=? AND revision=?', [json_encode($settings, JSON_THROW_ON_ERROR), $id, $input['revision']]);
            if (!$count) {
                throw new ConflictHttpException('Amenities changed. Refresh before saving.');
            }
            return self::read($db, $id);
        });
    }

    public static function validateSettings(array $input): array
    {
        $settings = $input['amenities'] ?? null;
        if (!is_array($settings) || array_diff_key($settings, self::NAMES) || !is_int($input['revision'] ?? null)) {
            throw new BadRequestHttpException('Check condo settings.');
        }
        foreach ($settings as $key=>$value) {
            if ($value === null) {
                continue;
            }
            $valid = match ($key) {
                'pool', 'rooftopPool' => is_int($value) && $value >= 0 && $value <= 99,
                'parking' => in_array($value, ['none','assigned','firstCome'], true),
                default => is_bool($value),
            };
            if (!$valid) {
                throw new BadRequestHttpException('Invalid amenity value.');
            }
        }
        return $settings;
    }

    public static function withNotes(array $settings, mixed $notes): array
    {
        if (!is_array($notes) || array_diff_key($notes, self::NAMES)) {
            throw new BadRequestHttpException('Check amenity notes.');
        }
        foreach ($notes as $key=>$note) {
            if (!is_string($note) || mb_strlen($note) > 500) {
                throw new BadRequestHttpException('Use up to 500 characters per amenity.');
            }
            if (trim($note) !== '') {
                $settings['_notes'][$key] = trim($note);
            }
        }
        return $settings;
    }

    // Retain legacy division values as optional tags, never as separate tour areas.
    public static function photoTag(string $name): ?string
    {
        return match (strtolower(trim($name))) {
            'elevator'=>'Elevator', 'security'=>'Security', 'front desk'=>'Front Desk',
            default=>null,
        };
    }

    public static function photoArea(string $name): string
    {
        return self::photoTag($name) !== null ? 'Other' : $name;
    }

    public static function areas(Connection $db, int $id): array
    {
        return array_values(array_filter(array_keys(self::brief($db, $id)['enabledAmenities']),
            static fn (string $name) => self::photoArea($name) === $name));
    }

    public static function brief(Connection $db, int $id): array
    {
        $profile = self::read($db, $id);
        $notes = [];
        $areas = [];
        foreach (self::NAMES as $key=>$name) {
            $value = $profile['amenities'][$key] ?? null;
            if ($value && $value !== 'none') {
                $areas[$name] = $value;
                if (isset($profile['amenityNotes'][$key])) {
                    $notes[$name] = $profile['amenityNotes'][$key];
                }
            }
        }
        return ['enabledAmenities'=>$areas, 'amenityNotes'=>$notes];
    }
}

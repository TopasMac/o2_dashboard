<?php

declare(strict_types=1);

namespace App\Service;

final class MyTaskInput
{
    private const DEFAULTS = [
        'description' => null,
        'notes' => null,
        'association' => null,
        'due_date' => null,
        'priority' => 'normal',
        'status' => 'pending',
    ];

    public static function create(array $input): array
    {
        if (isset($input['cancel_repeat']) || !isset($input['title']) || array_key_exists('status', $input)) {
            throw new \InvalidArgumentException('A title is required and status is set automatically.');
        }

        return self::update($input) + self::DEFAULTS;
    }

    public static function update(array $input): array
    {
        if (!$input) {
            throw new \InvalidArgumentException('Provide at least one task field.');
        }

        foreach ($input as $field => $value) {
            $valid = match ($field) {
                'title' => self::singleLine($value, 255) && trim($value) !== '',
                'description' => $value === null || self::singleLine($value, 500),
                'notes' => $value === null || is_string($value),
                'association' => self::validAssociation($value),
                'due_date' => $value === null || self::validDate($value),
                'priority' => in_array($value, ['normal', 'high'], true),
                'repeat_rule' => in_array($value, MyTaskRecurrence::RULES, true),
                'cancel_repeat' => in_array($value, ['skip','stop'], true),
                'status' => in_array($value, ['pending', 'in_progress', 'waiting', 'completed', 'cancelled'], true),
                default => false,
            };
            if (!$valid) {
                throw new \InvalidArgumentException("Invalid task field: $field");
            }
        }

        if (isset($input['title'])) {
            $input['title'] = trim($input['title']);
        }

        return $input;
    }

    private static function singleLine(mixed $value, int $limit): bool
    {
        return is_string($value) && !preg_match('/\R/u', $value) && mb_strlen($value) <= $limit;
    }

    private static function validAssociation(mixed $value): bool
    {
        if ($value === null) {
            return true;
        }
        if (!is_array($value)) {
            return false;
        }

        return match ($value['type'] ?? null) {
            'hausin', 'housekeepers' => count($value) === 1,
            'unit' => count($value) === 2 && is_int($value['unit_id'] ?? null)
                && $value['unit_id'] > 0 && $value['unit_id'] <= 2147483647,
            default => false,
        };
    }

    private static function validDate(mixed $value): bool
    {
        return is_string($value)
            && preg_match('/^([1-9][0-9]{3})-([0-9]{2})-([0-9]{2})$/D', $value, $parts)
            && checkdate((int) $parts[2], (int) $parts[3], (int) $parts[1]);
    }
}

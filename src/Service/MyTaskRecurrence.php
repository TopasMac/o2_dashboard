<?php

declare(strict_types=1);

namespace App\Service;

final class MyTaskRecurrence
{
    public const RULES = ['never', 'daily', 'weekly', 'monthly', 'yearly'];

    public static function next(array $task): ?string
    {
        if (!$task['repeat_rule']) {
            return null;
        }
        $current = new \DateTimeImmutable($task['scheduled_date'], new \DateTimeZone('UTC'));
        $anchorDay = (int) substr($task['repeat_anchor'], -2);
        $next = match ($task['repeat_rule']) {
            'daily' => $current->modify('+1 day'),
            'weekly' => $current->modify('+7 days'),
            'monthly' => $current->modify('first day of next month'),
            'yearly' => $current->modify('first day of this month')->modify('+1 year'),
        };
        if (in_array($task['repeat_rule'], ['monthly','yearly'], true)) {
            // Clamp only this occurrence. A short February must not shift March or future leap years.
            $next = $next->modify('+'.(min($anchorDay, (int) $next->format('t')) - 1).' days');
        }

        return $next->format('Y-m-d');
    }

    public static function configure(array $fields, array $row = []): array
    {
        $previous = $row['repeat_rule'] ?? null;
        $rule = $fields['repeat_rule'] ?? $previous;
        $cancel = $fields['cancel_repeat'] ?? null;
        unset($fields['cancel_repeat']);
        $closed = in_array($row['status'] ?? null, ['completed','cancelled'], true);
        if ($closed && isset($fields['repeat_rule'])) {
            throw new \InvalidArgumentException('Change the repeat schedule on the open occurrence.');
        }
        if ($previous && !$closed && ($fields['status'] ?? null) === 'cancelled') {
            if (!$cancel) {
                throw new \InvalidArgumentException('Choose whether to skip this occurrence or stop repeating.');
            }
            $fields['repeat_rule'] = $rule = $cancel === 'stop' ? 'never' : $previous;
        } elseif ($cancel) {
            throw new \InvalidArgumentException('Only an open repeating task can be skipped.');
        }
        if ($rule === 'never') {
            $fields['repeat_rule'] = $fields['repeat_anchor'] = $fields['scheduled_date'] = null;
        } elseif ($rule) {
            $date = array_key_exists('due_date', $fields) ? $fields['due_date'] : ($row['due_date'] ?? null);
            if (!$date) {
                throw new \InvalidArgumentException('Select an action date for repeating tasks.');
            }
            if ($rule !== $previous) {
                if (in_array($fields['status'] ?? null, ['completed','cancelled'], true)) {
                    throw new \InvalidArgumentException('Save the new schedule before closing this task.');
                }
                $fields['repeat_anchor'] = $fields['scheduled_date'] = $date;
            }
            if (strlen(self::next($fields + $row)) !== 10) {
                throw new \InvalidArgumentException('Next occurrence is outside the supported date range.');
            }
        }

        return $fields;
    }
}

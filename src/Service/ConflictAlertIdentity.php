<?php

namespace App\Service;

/** Acknowledgement of one conflict snapshot, never a change to reconciliation. */
final class ConflictAlertIdentity
{
    public static function forAlert(array $alert): string
    {
        $evidence = [];
        foreach (['unitId', 'dateSyncStatus', 'overlapWarning', 'bookingCheckIn', 'bookingCheckOut', 'icalCheckIn', 'icalCheckOut', 'icalEventId', 'icalReservationCode', 'icalIsBlock'] as $field) {
            $value = $alert[$field] ?? null;
            $evidence[$field] = $value instanceof \DateTimeInterface ? $value->format('Y-m-d') : $value;
        }
        return sprintf('booking-conflict:%d:%s:%s', $alert['bookingId'], $alert['conflictType'],
            substr(hash('sha256', json_encode($evidence, JSON_THROW_ON_ERROR)), 0, 32));
    }

    public static function isValid(mixed $key): bool
    {
        return is_string($key) && strlen($key) <= 191
            && (bool) preg_match('/^booking-conflict:[1-9][0-9]*:(?:date_mismatch|suspected_cancelled|overlap):[a-f0-9]{32}$/D', $key);
    }
}

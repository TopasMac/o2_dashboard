<?php

declare(strict_types=1);

namespace App\Service;

/** Explicit contracts for dashboard-only Airbnb notification types. */
final class NotificationPayload
{
    public static function normalize(array $input): array
    {
        $published = is_string($input['notification_type'] ?? null) && trim($input['notification_type']) === 'review_published';
        $moneySent = is_string($input['notification_type'] ?? null) && trim($input['notification_type']) === 'money_sent';
        $limits = ['source' => 32, 'notification_type' => 64, 'external_id' => 64, 'guest_name' => 255, 'unit_name' => 255, 'action_url' => 2048, 'received_at' => 40];
        $limits += $published ? ['review_date' => 10, 'check_in' => 10, 'check_out' => 10] : ['booking_dates' => 100];
        if ($moneySent) $limits['listing_name'] = 255;
        $errors = [];
        $data = [];
        foreach ($limits as $key => $limit) {
            $value = $input[$key] ?? null;
            if ((($published && in_array($key, ['check_in', 'check_out'], true)) || ($moneySent && $key === 'booking_dates')) && array_key_exists($key, $input) && $value === null) {
                $data[$key] = null;
                continue;
            }
            if (!is_string($value) || trim($value) === '' || mb_strlen($value) > $limit || preg_match('/[\x00-\x1f\x7f]/u', $value)) {
                $errors[$key] = "A non-empty string of at most $limit characters without control characters is required.";
            } else {
                $data[$key] = trim($value);
            }
        }
        if (array_diff(array_keys($input), [...array_keys($limits), ...($published ? ['rating', 'unit_id'] : []), ...($moneySent ? ['amount'] : [])])) $errors['fields'] = 'Unknown fields are not accepted.';
        if (($data['source'] ?? '') !== 'airbnb' || !in_array($data['notification_type'] ?? '', ['review_received', 'review_published', 'money_sent'], true)) {
            $errors['notification_type'] = 'Supported types are airbnb / review_received, review_published and money_sent.';
        }
        if (isset($data['external_id']) && !preg_match($moneySent ? '/^CLA-[A-Z0-9]{1,60}$/D' : '/^[0-9]{1,64}$/D', $data['external_id'])) $errors['external_id'] = $moneySent ? 'A resolution ID starting CLA- followed by uppercase letters/digits is required.' : 'A digits-only string is required.';
        if ($moneySent) {
            $amount = $input['amount'] ?? null;
            if ((!is_int($amount) && !is_float($amount)) || !is_finite((float) $amount) || $amount <= 0 || $amount > 90071992547409 || round($amount, 2) != $amount) {
                $errors['amount'] = 'A positive finite JSON number with at most two decimal places is required.';
            } else {
                // Canonical whole numbers keep retries stable after JSON storage.
                $data['amount'] = floor($amount) == $amount ? (int) $amount : $amount;
            }
        }
        if ($published) {
            if (!is_int($input['rating'] ?? null) || $input['rating'] < 1 || $input['rating'] > 5) {
                $errors['rating'] = 'An integer from 1 to 5 is required.';
            } else $data['rating'] = $input['rating'];
            if (!array_key_exists('unit_id', $input) || ($input['unit_id'] !== null && (!is_int($input['unit_id']) || $input['unit_id'] < 1 || $input['unit_id'] > 2147483647))) {
                $errors['unit_id'] = 'A positive integer or null is required.';
            } else $data['unit_id'] = $input['unit_id']; // Metadata only: no lookup or Unit relationship.
            foreach (['review_date', 'check_in', 'check_out'] as $field) {
                if (!isset($data[$field])) continue;
                $date = \DateTimeImmutable::createFromFormat('!Y-m-d', $data[$field], new \DateTimeZone('UTC'));
                if (!$date || $date->format('Y-m-d') !== $data[$field]) $errors[$field] = 'A valid YYYY-MM-DD date is required.';
            }
            if (isset($data['check_in'], $data['check_out']) && !isset($errors['check_in']) && !isset($errors['check_out']) && $data['check_out'] <= $data['check_in']) {
                $errors['check_out'] = 'Must be after check_in.';
            }
        }
        if (isset($data['action_url'])) {
            $url = parse_url($data['action_url']);
            if (!$url || ($url['scheme'] ?? '') !== 'https' || ($url['host'] ?? '') !== 'www.airbnb.com'
                || isset($url['user']) || isset($url['pass']) || isset($url['port']) || isset($url['query']) || isset($url['fragment'])
                || ($url['path'] ?? '') !== ($moneySent ? '/resolutions/'.($data['external_id'] ?? '') : ($published ? '/progress/reviews/details/'.($data['external_id'] ?? '') : '/hosting/reviews/'.($data['external_id'] ?? '').'/edit'))) {
                $errors['action_url'] = $moneySent ? 'Expected the HTTPS www.airbnb.com/resolutions/<external_id> URL.' : ($published ? 'Expected the HTTPS www.airbnb.com/progress/reviews/details/<external_id> URL.' : 'Expected the HTTPS www.airbnb.com review-edit URL for this external_id.');
            }
        }
        if (isset($data['received_at'])) {
            $value = $data['received_at'];
            $date = false;
            if (preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/D', $value)) {
                $date = \DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:sP', str_replace('Z', '+00:00', $value));
                $warnings = \DateTimeImmutable::getLastErrors();
                if ($warnings && ($warnings['warning_count'] || $warnings['error_count'])) $date = false;
                if ($date && $date->format('Y-m-d\TH:i:sP') !== str_replace('Z', '+00:00', $value)) $date = false;
            }
            if (!$date) $errors['received_at'] = 'A valid ISO 8601 timestamp including seconds and timezone is required.';
            else $data['received_at'] = $date->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z');
        }
        return [$data, $errors];
    }
}

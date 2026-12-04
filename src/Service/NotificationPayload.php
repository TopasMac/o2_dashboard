<?php

declare(strict_types=1);

namespace App\Service;

/** The first type adapter. New types must explicitly define validation and presentation. */
final class NotificationPayload
{
    public static function normalize(array $input): array
    {
        $limits = ['source' => 32, 'notification_type' => 64, 'external_id' => 64, 'guest_name' => 255, 'unit_name' => 255, 'booking_dates' => 100, 'action_url' => 2048, 'received_at' => 40];
        $errors = [];
        $data = [];
        foreach ($limits as $key => $limit) {
            $value = $input[$key] ?? null;
            if (!is_string($value) || trim($value) === '' || mb_strlen($value) > $limit || preg_match('/[\x00-\x1f\x7f]/u', $value)) {
                $errors[$key] = "A non-empty string of at most $limit characters without control characters is required.";
            } else {
                $data[$key] = trim($value);
            }
        }
        if (array_diff(array_keys($input), array_keys($limits))) $errors['fields'] = 'Unknown fields are not accepted.';
        if (($data['source'] ?? '') !== 'airbnb' || ($data['notification_type'] ?? '') !== 'review_received') {
            $errors['notification_type'] = 'Only airbnb / review_received is supported initially.';
        }
        if (isset($data['external_id']) && !preg_match('/^[0-9]{1,64}$/D', $data['external_id'])) $errors['external_id'] = 'A digits-only string is required.';
        if (isset($data['action_url'])) {
            $url = parse_url($data['action_url']);
            if (!$url || ($url['scheme'] ?? '') !== 'https' || ($url['host'] ?? '') !== 'www.airbnb.com'
                || isset($url['user']) || isset($url['pass']) || isset($url['port']) || isset($url['query']) || isset($url['fragment'])
                || ($url['path'] ?? '') !== '/hosting/reviews/'.($data['external_id'] ?? '').'/edit') {
                $errors['action_url'] = 'Expected the HTTPS www.airbnb.com review-edit URL for this external_id.';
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

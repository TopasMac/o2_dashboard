<?php

declare(strict_types=1);

namespace App\Service;

use Doctrine\DBAL\Connection;

/** Writes only validated Airbnb review_published events. Never changes an existing rating. */
final class PublishedReviewRatings
{
    public function __construct(private readonly Connection $db) {}

    public function record(array $payload, bool $apply = true): string
    {
        $row = [
            'airbnb_review_id' => $payload['external_id'],
            'unit_name' => $payload['unit_name'],
            'guest_name' => $payload['guest_name'],
            'check_in' => $payload['check_in'],
            'check_out' => $payload['check_out'],
            'rating' => $payload['rating'],
            'date' => $payload['review_date'],
            'url' => $payload['action_url'],
        ];
        $existing = $this->db->fetchAssociative(
            'SELECT * FROM reviews_airbnb_rating WHERE airbnb_review_id = ?', [$row['airbnb_review_id']]
        );
        if ($existing) {
            $existing['rating'] = (int) $existing['rating'];
            foreach ($row as $field => $value) {
                if ($existing[$field] !== $value) return 'conflicts';
            }
            return 'existing';
        }
        if (!$apply) return 'missing';

        // Match the dedicated importer by unique unit name. The submitted ID is metadata only.
        $unitId = $this->db->fetchOne('SELECT id FROM unit WHERE unit_name = ?', [AirbnbReviewUnitName::forLookup($row['unit_name'])]);
        $row['unit_id'] = $unitId === false ? null : (int) $unitId;
        $this->db->insert('reviews_airbnb_rating', $row);
        return 'inserted';
    }

    public function backfill(bool $apply): array
    {
        return $this->db->transactional(function () use ($apply): array {
            $counts = ['missing' => 0, 'inserted' => 0, 'existing' => 0, 'conflicts' => 0, 'invalid' => 0];
            $events = $this->db->fetchAllAssociative(
                "SELECT external_id, payload FROM notification
                 WHERE source = 'airbnb' AND notification_type = 'review_published' ORDER BY id"
            );
            foreach ($events as $event) {
                $raw = json_decode($event['payload'], true, flags: JSON_THROW_ON_ERROR);
                [$payload, $errors] = NotificationPayload::normalize($raw);
                if ($errors || $payload['notification_type'] !== 'review_published'
                    || $payload['external_id'] !== $event['external_id']) {
                    ++$counts['invalid'];
                    continue;
                }
                ++$counts[$this->record($payload, $apply)];
            }
            if ($apply && ($counts['invalid'] || $counts['conflicts'])) {
                throw new \RuntimeException('Backfill rolled back. Resolve conflicting or invalid reviews before applying.');
            }
            return $counts;
        });
    }
}

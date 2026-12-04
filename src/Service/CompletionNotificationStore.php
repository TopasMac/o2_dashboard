<?php
namespace App\Service;

use Doctrine\DBAL\Connection;

class CompletionNotificationStore
{
    public function __construct(private Connection $db) {}

    public function record(array $payload, bool $suppressed): void
    {
        // Same connection and transaction as the ORM update. Preserve the event and payload if the same event is recorded twice.
        $this->db->executeStatement('INSERT INTO completion_notification (event_id, state, payload, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE event_id = event_id', [
            $payload['event_id'], $suppressed ? 'suppressed' : 'pending',
            $suppressed ? null : json_encode($payload, JSON_THROW_ON_ERROR),
        ]);
    }
}

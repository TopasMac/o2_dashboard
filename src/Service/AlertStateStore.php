<?php

namespace App\Service;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;

/** Only interaction state lives here. Resolution remains derived from business data. */
final class AlertStateStore
{
    public function __construct(private readonly Connection $connection) {}

    public function forUser(int $userId): array
    {
        $states = [];
        foreach ($this->connection->fetchAllAssociative(
            'SELECT occurrence_key, read_at, dismissed_at FROM alert_user_state WHERE user_id = ?', [$userId]
        ) as $row) {
            $states[$row['occurrence_key']] = ['readAt' => $row['read_at'], 'dismissedAt' => $row['dismissed_at']];
        }
        return $states;
    }

    public function mark(int $userId, array $keys, string $action): void
    {
        if (!in_array($action, ['read', 'dismiss'], true)) {
            throw new \InvalidArgumentException('Unsupported alert action');
        }
        $column = $action === 'read' ? 'read_at' : 'dismissed_at';
        $now = (new \DateTimeImmutable('now', new \DateTimeZone('UTC')))->format('Y-m-d H:i:s');
        $this->connection->transactional(function () use ($userId, $keys, $column, $now): void {
            foreach (array_unique($keys) as $key) {
                try {
                    $this->connection->insert('alert_user_state', ['user_id' => $userId, 'occurrence_key' => $key, $column => $now]);
                } catch (UniqueConstraintViolationException) {
                    // Preserve first interaction times; concurrent tabs and retries are idempotent.
                    $this->connection->executeStatement(
                        "UPDATE alert_user_state SET $column = COALESCE($column, ?) WHERE user_id = ? AND occurrence_key = ?",
                        [$now, $userId, $key]
                    );
                }
            }
        });
    }
}

<?php
namespace App\Service;

use Doctrine\DBAL\Connection;
use Psr\Log\LoggerInterface;

final class CompletionNotificationDispatcher
{
    public function __construct(private Connection $db, private CompletionNotificationConfig $config, private CompletionNotificationDelivery $delivery, private LoggerInterface $logger) {}

    public function dispatch(int $limit = 10): int
    {
        if (!$this->config->enabled() || $this->db->isTransactionActive()) return 0;
        // Connection-scoped advisory lock serializes request termination and command workers.
        if (!(int) $this->db->fetchOne("SELECT GET_LOCK('hausin_completion_delivery', 0)")) return 0;
        $sent = 0;
        try {
            $rows = $this->db->fetchAllAssociative("SELECT event_id, payload, attempts FROM completion_notification WHERE state = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= UTC_TIMESTAMP()) ORDER BY created_at, event_id LIMIT ".max(1, min(100, $limit)));
            foreach ($rows as $row) {
                $attempt = (int) $row['attempts'] + 1;
                $delay = $attempt === 1 ? 60 : 300;
                if ($attempt > 3) {
                    $this->fail($row['event_id']);
                    continue;
                }
                // Record the attempt before HTTP so interrupted workers cannot retry indefinitely.
                $this->db->executeStatement(
                    'UPDATE completion_notification SET attempts = ?, next_attempt_at = TIMESTAMPADD(SECOND, ?, UTC_TIMESTAMP()) WHERE event_id = ?',
                    [$attempt, $delay, $row['event_id']]
                );
                try {
                    $this->delivery->send(json_decode($row['payload'], true, 512, JSON_THROW_ON_ERROR));
                    $this->db->executeStatement("UPDATE completion_notification SET state = 'delivered', delivered_at = UTC_TIMESTAMP(), next_attempt_at = NULL WHERE event_id = ?", [$row['event_id']]);
                    ++$sent;
                } catch (\Throwable $error) {
                    if ($attempt >= 3 || ($error instanceof CompletionDeliveryException && !$error->retryable)) {
                        $this->fail($row['event_id']);
                        continue;
                    }
                    if ($error instanceof CompletionDeliveryException && $error->retryAfterSeconds > $delay) {
                        $this->db->executeStatement(
                            'UPDATE completion_notification SET next_attempt_at = TIMESTAMPADD(SECOND, ?, UTC_TIMESTAMP()) WHERE event_id = ?',
                            [min($error->retryAfterSeconds, 86400), $row['event_id']]
                        );
                    }
                    $this->logger->warning('Completion delivery pending retry.', ['event_id' => $row['event_id']]);
                }
            }
        } finally {
            $this->db->fetchOne("SELECT RELEASE_LOCK('hausin_completion_delivery')");
        }
        return $sent;
    }
    private function fail(string $eventId): void
    {
        $this->db->executeStatement(
            "UPDATE completion_notification SET state = 'failed', next_attempt_at = NULL WHERE event_id = ?",
            [$eventId]
        );
        $this->logger->warning('Completion delivery needs review.', ['event_id' => $eventId]);
    }
}

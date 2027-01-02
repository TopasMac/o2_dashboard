<?php

declare(strict_types=1);

namespace App\Service;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;

/** DBAL writes keep event creation and recipient assignment atomic, with no business listeners. */
final class NotificationStore
{
    private readonly PublishedReviewRatings $ratings;

    public function __construct(private readonly Connection $db, private readonly NotificationClock $clock)
    {
        $this->ratings = new PublishedReviewRatings($db);
    }

    /** Store a short summary only. The dialog reads the original submission on demand. */
    public function notifyInquiry(array $data, int $recipientId, int $submittedAt): void
    {
        $title = match ($data['kind']) {
            'proposal' => 'Management Inquiry'.($data['location'] === 'other' ? '' : ' · '.$data['location']),
            'broker' => 'Broker Inquiry',
            'message' => 'General Inquiry',
        };
        $detail = match ($data['kind']) {
            'proposal' => match ($data['bedrooms']) {
                'studio' => 'Studio',
                '1' => '1 bedroom',
                default => $data['bedrooms'].' bedrooms',
            },
            'broker' => $data['agency'] ?? '',
            default => '',
        };
        [$status] = $this->import([
            'source'=>'website', 'notification_type'=>'website_inquiry', 'external_id'=>$data['id'],
            'kind'=>$data['kind'], 'title'=>$title, 'summary'=>$data['name'].($detail === '' ? '' : ' · '.$detail),
            'received_at'=>gmdate(DATE_ATOM, $submittedAt), 'action_url'=>null,
        ], $recipientId);
        if ($status >= 300) throw new \RuntimeException('Cannot deliver inquiry notification.');
    }

    public function inquiryDetails(int $userId, int $notificationId, string $environment): ?array
    {
        $body = $this->db->fetchOne(
            "SELECT i.payload FROM notification n
             JOIN notification_user_state s ON s.notification_id=n.id
             JOIN website_inquiry i ON i.id=n.external_id
             WHERE n.id=? AND s.user_id=? AND n.source='website'
             AND n.notification_type='website_inquiry' AND i.environment=?",
            [$notificationId, $userId, $environment]
        );
        return $body === false ? null : json_decode($body, true, flags: JSON_THROW_ON_ERROR);
    }

    public function import(array $payload, int $recipientId): array
    {
        try {
            return $this->db->transactional(function () use ($payload, $recipientId): array {
                $existing = $this->existing($payload);
                if ($existing) {
                    $result = $this->duplicate($existing, $payload);
                    return $this->withPublishedRating($payload, $result);
                }
                if (!$this->validRecipient($recipientId)) {
                    return [503, ['status' => 'unavailable', 'persisted' => false, 'message' => 'Notification recipient is not configured as an enabled administrator.']];
                }
                $now = $this->clock->now();
                $inquiry = $payload['source'] === 'website' && $payload['notification_type'] === 'website_inquiry';
                $software = $payload['source'] === 'software' && $payload['notification_type'] === 'software_expense';
                $gas = $payload['source'] === 'cancun_gas' && $payload['notification_type'] === 'gas_receipt';
                $totalplay = $payload['source'] === 'totalplay' && $payload['notification_type'] === 'totalplay_statement';
                $cfe = $payload['source'] === 'cfe' && $payload['notification_type'] === 'cfe_invoice';
                $gigNet = $payload['source'] === 'gignet' && $payload['notification_type'] === 'gignet_invoice';
                $unit = '(Unknown)';
                if (($gas || $cfe || $gigNet || $totalplay) && $payload['unit_id'] !== null) {
                    $unit = $this->unitName($payload);
                    if (!$unit) {
                        return [422, ['status' => 'unknown_unit', 'persisted' => false]];
                    }
                }
                $frontDesk = $payload['source'] === 'owners2' && $payload['notification_type'] === 'front_desk_booking';
                $stripePayment = $payload['source'] === 'stripe' && $payload['notification_type'] === 'payment_received';
                $moneySent = $payload['notification_type'] === 'money_sent';
                $change = $payload['notification_type'] === 'reservation_change_requested';
                $published = $payload['notification_type'] === 'review_published';
                $this->db->insert('notification', [
                    'source' => $payload['source'], 'notification_type' => $payload['notification_type'], 'external_id' => $payload['external_id'],
                    'title' => match (true) {
                        $inquiry => $payload['title'],
                        $software && $payload['provider'] === 'AWS' => 'AWS · '.($payload['billing_period'] ?? 'Monthly statement'),
                        $software => $payload['provider'].' · Invoice',
                        $gigNet => 'GigNet · '.$unit,
                        $totalplay => 'Totalplay · '.$unit,
                        $cfe => $unit.' · CFE',
                        $gas => $unit.' · Cancun Gas',
                        $frontDesk => 'New Booking',
                        $stripePayment => 'Payment received · '.$payload['formatted_amount'],
                        $change => 'Reservation change requested',
                        $moneySent => 'Airbnb — Money Sent',
                        $published => 'New Airbnb Review',
                        default => 'Guest wrote a review',
                    },
                    'message' => match (true) {
                        $software, $inquiry => $payload['summary'],
                        $gigNet, $totalplay => $payload['amount_label'].' · '.$payload['due_label'],
                        $cfe => $payload['unit_id'] === null ? 'Service '.$payload['contract'] : 'Electricity invoice',
                        $gas => 'Contract '.$payload['contract'],
                        $frontDesk => $payload['unit_name'].' · '.$payload['guest_name'],
                        $stripePayment => $payload['description'] ?: 'Stripe payment',
                        $change => $payload['guest_name'].' requested a reservation change.',
                        $moneySent => 'Money sent to '.$payload['guest_name'].'.',
                        $published => ($payload['guest_name'] ?? 'A guest').' left a '.$payload['rating'].'-star review.',
                        default => $payload['guest_name'].' has written you a review.',
                    },
                    'priority' => $inquiry || $gas || $cfe || $gigNet || $totalplay || $frontDesk || $change || self::isLowRatedReview($payload) ? 'high' : 'normal',
                    'action_url' => $frontDesk ? '' : $payload['action_url'],
                    'action_label' => match (true) {
                        $inquiry => 'View inquiry',
                        $software => null,
                        $gigNet => 'Link de pago',
                        $totalplay => 'Ver estado de cuenta',
                        $cfe => 'View PDF',
                        $gas => 'View receipt',
                        $frontDesk => 'Copy',
                        $stripePayment => 'View payment in Stripe',
                        $change => 'Review',
                        $moneySent => 'View details',
                        $published => 'View review',
                        default => 'Write review',
                    },
                    'payload' => json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                    'email_received_at' => ($frontDesk ? $now : new \DateTimeImmutable($payload['received_at']))->format('Y-m-d H:i:s'),
                    'received_at' => $now->format('Y-m-d H:i:s'),
                ]);
                $id = (int) $this->db->lastInsertId();
                $this->db->insert('notification_user_state', ['notification_id' => $id, 'user_id' => $recipientId,
                    'read_at' => null, 'archived_at' => null, 'auto_archive_at' => $now->modify('+30 days')->format('Y-m-d H:i:s')]);
                return $this->withPublishedRating($payload, [201, ['status' => 'created', 'persisted' => true, 'id' => $id]]);
            });
        } catch (UniqueConstraintViolationException) {
            // The transaction has rolled back. A competing intake must not reset personal state.
            $existing = $this->existing($payload);
            return $existing ? $this->duplicate($existing, $payload)
                : [409, ['status' => 'conflict', 'persisted' => false, 'message' => 'Concurrent import; retry the same payload.']];
        }
    }

    private function withPublishedRating(array $payload, array $result): array
    {
        // A matching retry can repair a pre-migration notification without touching its inbox state.
        if ($result[0] < 300 && $payload['source'] === 'airbnb' && $payload['notification_type'] === 'review_published') {
            if ($this->ratings->record($payload) === 'conflicts') {
                $result[1]['rating_conflict'] = true;
            }
        }
        return $result;
    }

    private static function isLowRatedReview(array $payload): bool
    {
        return ($payload['notification_type'] ?? null) === 'review_published'
            && in_array($payload['rating'] ?? null, [1, 2, 3], true);
    }

    private function validRecipient(int $recipientId): bool
    {
        $recipient = $this->db->fetchAssociative('SELECT roles, is_enabled FROM user WHERE id = ?', [$recipientId]);
        $roles = $recipient ? json_decode($recipient['roles'], true, flags: JSON_THROW_ON_ERROR) : [];
        return $recipient && $recipient['is_enabled'] && in_array('ROLE_ADMIN', $roles, true)
            && !in_array('ROLE_POWER_AUTOMATE', $roles, true);
    }

    private function unitName(array $payload): string|false|null
    {
        return $this->db->fetchOne('SELECT unit_name FROM unit WHERE id = ?', [$payload['unit_id']]);
    }

    private function unresolved(array $existing, array $payload): ?array
    {
        if (!isset($payload['unit_id'])) return null;
        $original = json_decode($existing['payload'], true, flags: JSON_THROW_ON_ERROR);
        return isset($original['unit_id']) ? null : $original;
    }

    /** Read-only compatibility with AWS notifications saved before billing-month keys. */
    public function softwareExpense(array $mail): ?array
    {
        $event = SoftwareExpense::parse($mail);
        if (!$event || $event['provider'] !== 'AWS') return $event;

        SoftwareExpense::matches($mail['from'], $mail['subject'], $match);
        $legacyId = null;
        $rows = $this->db->iterateAssociative(
            'SELECT external_id, payload FROM notification WHERE source = ? AND notification_type = ? AND payload NOT LIKE ?',
            ['software', 'software_expense', '%"billing_month"%']
        );
        foreach ($rows as $row) {
            $old = json_decode($row['payload'], true, flags: JSON_THROW_ON_ERROR);
            if (($old['provider'] ?? null) !== 'AWS') continue;
            // The previous importer always serialized received_at in UTC.
            $expected = hash('sha256', 'AWS:'.$match[1].':'.substr($old['received_at'], 0, 7));
            if ($expected !== $row['external_id']) continue;
            if (empty($old['billing_period'])) return null;
            if ($old['billing_period'] !== $event['billing_period']) continue;
            if ($legacyId !== null) return null;
            $legacyId = $expected;
        }
        if ($legacyId !== null) {
            if ($this->existing($event)) return null;
            // Compare against the original payload without changing its identifier or state.
            $event['external_id'] = $legacyId;
            unset($event['billing_month']);
        }
        return $event;
    }

    public function previewSoftwareExpense(array $payload, int $recipientId): string
    {
        $existing = $this->existing($payload);
        if (!$existing) return $this->validRecipient($recipientId) ? 'new' : 'blocked';
        return $this->duplicate($existing, $payload)[0] === 200 ? 'duplicate' : 'blocked';
    }

    /** Read-only equivalent of import for a parsed utility event. Never calls inbox (which can archive). */
    public function previewUtility(array $payload, int $recipientId): string
    {
        $existing = $this->existing($payload);
        if ($existing && $this->unresolved($existing, $payload) === null) return 'duplicate';
        if (!$existing && !$this->validRecipient($recipientId)) return 'blocked';
        if (isset($payload['unit_id']) && !$this->unitName($payload)) return 'blocked';
        return $existing ? 'resolved' : 'new';
    }

    private function existing(array $payload): array|false
    {
        return $this->db->fetchAssociative('SELECT id, payload FROM notification WHERE source = ? AND notification_type = ? AND external_id = ?',
            [$payload['source'], $payload['notification_type'], $payload['external_id']]);
    }

    private function duplicate(array $existing, array $payload): array
    {
        $gas = $payload['source'] === 'cancun_gas' && $payload['notification_type'] === 'gas_receipt';
        $totalplay = $payload['source'] === 'totalplay' && $payload['notification_type'] === 'totalplay_statement';
        $cfe = $payload['source'] === 'cfe' && $payload['notification_type'] === 'cfe_invoice';
        $gigNet = $payload['source'] === 'gignet' && $payload['notification_type'] === 'gignet_invoice';
        if ($gas || $cfe || $gigNet || $totalplay) {
            $original = $this->unresolved($existing, $payload);
            if ($original !== null) {
                $unit = $this->unitName($payload);
                if (!$unit) {
                    return [422, ['status' => 'unknown_unit', 'persisted' => false]];
                }
                $original['unit_id'] = $payload['unit_id'];
                if ($gigNet || $totalplay) unset($original['contract']);
                $this->db->update('notification', [
                    'title' => match (true) { $gas => $unit.' · Cancun Gas', $cfe => $unit.' · CFE', $gigNet => 'GigNet · '.$unit, default => 'Totalplay · '.$unit },
                    ...($cfe ? ['message' => 'Electricity invoice'] : []),
                    'payload' => json_encode($original, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                ], ['id' => $existing['id']]);
                return [200, ['status' => 'resolved', 'persisted' => true, 'id' => (int) $existing['id']]];
            }
        }
        // Forwarding the same receipt or retrying a Stripe payment can change the timestamp.
        if (($payload['source'] === 'stripe' && $payload['notification_type'] === 'payment_received')
            || $gas || $cfe || $gigNet || $totalplay) {
            return [200, ['status' => 'duplicate', 'persisted' => false, 'id' => (int) $existing['id']]];
        }
        // JSON key order is not meaningful, but every submitted normalized value is.
        $original = json_decode($existing['payload'], true, flags: JSON_THROW_ON_ERROR);
        if ($payload['source'] === 'software' && $payload['notification_type'] === 'software_expense') {
            $same = SoftwareExpense::fingerprint($original) === SoftwareExpense::fingerprint($payload);
        } else {
            ksort($original);
            ksort($payload);
            $same = $original === $payload;
        }
        return [$same ? 200 : 409, ['status' => $same ? 'duplicate' : 'conflict', 'persisted' => false, 'id' => (int) $existing['id']]];
    }

    /** No read state changes on GET. Only elapsed archival deadlines are materialized. */
    public function inbox(int $userId, string $view, int $page, int $limit): array
    {
        $this->archiveDue($userId);
        // Snapshot the arrival cursor before fetching rows. A concurrent insert is picked up next time.
        $latestId = (int) $this->db->fetchOne('SELECT COALESCE(MAX(notification_id), 0) FROM notification_user_state WHERE user_id = ?', [$userId]);
        $where = 's.user_id = ? AND s.archived_at IS '.($view === 'active' ? 'NULL' : 'NOT NULL');
        $rows = $this->db->fetchAllAssociative('SELECT n.*, s.read_at, s.archived_at, s.auto_archive_at FROM notification n JOIN notification_user_state s ON s.notification_id = n.id WHERE '.$where.' AND n.id <= '.$latestId.' ORDER BY n.received_at DESC, n.id DESC LIMIT '.$limit.' OFFSET '.(($page - 1) * $limit), [$userId]);
        foreach ($rows as &$row) {
            $row['id'] = (int) $row['id'];
            $row['payload'] = json_decode($row['payload'], true, flags: JSON_THROW_ON_ERROR);
            // Reviews imported before rating-based priority were stored as normal.
            if ($row['priority'] === 'normal' && self::isLowRatedReview($row['payload'])) {
                $row['priority'] = 'high';
            }
            foreach (['email_received_at', 'received_at', 'read_at', 'archived_at', 'auto_archive_at'] as $key) {
                if ($row[$key] !== null) $row[$key] = str_replace(' ', 'T', $row[$key]).'Z';
            }
        }
        unset($row);
        // Match the legacy review promotion above across every page, regardless of read state.
        $counts = $this->db->fetchAssociative(
            "SELECT COUNT(*) AS total, COUNT(CASE WHEN n.priority = 'high'
                OR (n.priority = 'normal' AND n.notification_type = 'review_published'
                    AND JSON_EXTRACT(n.payload, '$.rating') IN (1, 2, 3))
                THEN 1 END) AS high_count
             FROM notification_user_state s JOIN notification n ON n.id = s.notification_id
             WHERE ".$where.' AND n.id <= ?', [$userId, $latestId]
        );
        return ['items' => $rows, 'view' => $view, 'page' => $page, 'limit' => $limit,
            'total' => (int) $counts['total'], 'high_count' => (int) $counts['high_count'],
            'unread_count' => $this->unreadCount($userId),
            // Include archived/read records so restores never look like new arrivals.
            'latest_id' => $latestId];
    }

    /** Complete ownership validation before any batch action; a hidden ID never leaks another recipient's data. */
    public function mark(int $userId, array $ids, string $action): bool
    {
        return $this->db->transactional(function () use ($userId, $ids, $action): bool {
            $placeholders = implode(',', array_fill(0, count($ids), '?'));
            $params = [$userId, ...$ids];
            $where = 'user_id = ? AND notification_id IN ('.$placeholders.')';
            $lock = $this->db->getDatabasePlatform()->getName() === 'mysql' ? ' FOR UPDATE' : '';
            $owned = $this->db->fetchFirstColumn('SELECT notification_id FROM notification_user_state WHERE '.$where.$lock, $params);
            if (count($owned) !== count($ids)) return false;
            $this->archiveDue($userId);
            $now = $this->clock->now();
            $stamp = $now->format('Y-m-d H:i:s');
            switch ($action) {
                case 'read':
                    $sql = 'read_at = COALESCE(read_at, ?)'; $values = [$stamp]; break;
                case 'unread':
                    $sql = 'read_at = NULL'; $values = []; break;
                case 'archive':
                    $sql = 'archived_at = COALESCE(archived_at, ?)'; $values = [$stamp]; break;
                case 'restore':
                    // Repeated restore is a no-op; it must not keep extending the deadline.
                    $where .= ' AND archived_at IS NOT NULL';
                    $sql = 'archived_at = NULL, auto_archive_at = ?'; $values = [$now->modify('+30 days')->format('Y-m-d H:i:s')]; break;
                default:
                    throw new \InvalidArgumentException('Unsupported notification action.');
            }
            $this->db->executeStatement('UPDATE notification_user_state SET '.$sql.' WHERE '.$where, [...$values, ...$params]);
            return true;
        });
    }

    public function archiveDue(?int $userId = null): int
    {
        $sql = 'UPDATE notification_user_state SET archived_at = auto_archive_at WHERE archived_at IS NULL AND auto_archive_at <= ?';
        // Leads remain active until explicitly archived, including after a restore.
        $sql .= " AND NOT EXISTS (SELECT 1 FROM notification n WHERE n.id=notification_user_state.notification_id
            AND n.source='website' AND n.notification_type='website_inquiry')";
        $params = [$this->clock->now()->format('Y-m-d H:i:s')];
        if ($userId !== null) { $sql .= ' AND user_id = ?'; $params[] = $userId; }
        return $this->db->executeStatement($sql, $params);
    }

    private function unreadCount(int $userId): int
    {
        return (int) $this->db->fetchOne('SELECT COUNT(*) FROM notification_user_state WHERE user_id = ? AND read_at IS NULL AND archived_at IS NULL', [$userId]);
    }
}

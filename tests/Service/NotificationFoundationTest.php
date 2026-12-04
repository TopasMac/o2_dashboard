<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Command\ArchiveNotificationsCommand;
use App\Service\{NotificationClock, NotificationImporter, NotificationPayload, NotificationStore};
use App\Tests\Support\NotificationDatabase;
use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Tester\CommandTester;

final class NotificationFoundationTest extends TestCase
{
    private Connection $db;
    private NotificationStore $store;
    private NotificationImporter $importer;
    private \DateTimeImmutable $now;

    protected function setUp(): void
    {
        $this->db = NotificationDatabase::create();
        $this->now = new \DateTimeImmutable('2026-12-04T12:00:00Z');
        $clock = $this->createMock(NotificationClock::class);
        $clock->method('now')->willReturnCallback(fn () => $this->now);
        $this->store = new NotificationStore($this->db, $clock);
        $this->importer = new NotificationImporter($this->store, 1);
    }

    private function create(string $id = '9900000000000000001'): int
    {
        [$status, $body] = $this->importer->import(NotificationDatabase::payload($id));
        self::assertSame(201, $status);
        return $body['id'];
    }

    public function testIntakeAndRetriesPreserveContentRecipientAndState(): void
    {
        $id = $this->create();
        $initial = $this->store->inbox(1, 'active', 1, 25);
        self::assertSame(1, $initial['unread_count']);
        self::assertSame('2026-12-04T12:00:00Z', $initial['items'][0]['received_at']);
        self::assertSame('2026-11-29T06:38:35Z', $initial['items'][0]['email_received_at']);
        self::assertSame('2027-01-03T12:00:00Z', $initial['items'][0]['auto_archive_at']);
        self::assertNull($initial['items'][0]['read_at']); // Listing is not reading.
        $this->store->mark(1, [$id], 'read'); $this->store->mark(1, [$id], 'archive');
        $before = $this->db->fetchAllAssociative('SELECT * FROM notification_user_state');
        $this->now = $this->now->modify('+2 days');
        $retry = array_reverse(NotificationDatabase::payload(), true);
        $retry['received_at'] = '2026-11-29T01:38:35-05:00';
        [$status, $body] = $this->importer->import($retry);
        self::assertSame(200, $status); self::assertSame('duplicate', $body['status']); self::assertSame($id, $body['id']);
        self::assertFalse($body['persisted']);
        self::assertSame($before, $this->db->fetchAllAssociative('SELECT * FROM notification_user_state'));
        self::assertSame(1, (int) $this->db->fetchOne('SELECT COUNT(*) FROM notification'));
        self::assertSame([], $this->store->inbox(2, 'active', 1, 25)['items']);
        foreach (['Another Guest', '001', '1'] as $guest) {
            self::assertSame(409, $this->importer->import(array_replace(NotificationDatabase::payload(), ['guest_name' => $guest]))[0]);
        }
        $p = NotificationDatabase::payload('9900000000000000002'); $p['guest_name'] = '001';
        self::assertSame(201, $this->importer->import($p)[0]);
        $p['guest_name'] = '1'; self::assertSame(409, $this->importer->import($p)[0]);
    }

    public function testValidationFailsBeforeAnyWrite(): void
    {
        $changes = [
            ['external_id' => 123], ['external_id' => '-1'], ['source' => 'other'], ['notification_type' => 'unknown'],
            ['guest_name' => ''], ['unit_name' => str_repeat('é', 256)], ['booking_dates' => "bad\ntext"],
            ['action_url' => 'javascript:alert(1)'], ['action_url' => 'https://www.airbnb.com.evil.test/hosting/reviews/1/edit'],
            ['action_url' => 'https://user@www.airbnb.com/hosting/reviews/9900000000000000001/edit'],
            ['action_url' => 'https://www.airbnb.com/hosting/reviews/2/edit'],
            ['received_at' => '2026-02-30T06:38:35+00:00'], ['received_at' => '2026-11-29T06:38:35'],
            ['received_at' => '2026-11-29T06:38:35+99:99'], ['received_at' => ['bad']], ['user_id' => 2], ['priority' => 'critical'],
        ];
        foreach ($changes as $change) {
            self::assertSame(422, $this->importer->import(array_replace(NotificationDatabase::payload(), $change))[0], json_encode($change));
        }
        self::assertSame(0, (int) $this->db->fetchOne('SELECT COUNT(*) FROM notification'));
    }

    public function testRecipientMustBeExplicitEnabledAdminAndNotIntegration(): void
    {
        foreach ([0, 3, 4, 999] as $recipient) self::assertSame(503, (new NotificationImporter($this->store, $recipient))->import(NotificationDatabase::payload())[0]);
        $this->db->update('user', ['is_enabled' => 0], ['id' => 1]);
        self::assertSame(503, $this->importer->import(NotificationDatabase::payload())[0]);
        self::assertSame(0, (int) $this->db->fetchOne('SELECT COUNT(*) FROM notification'));
    }

    public function testRecipientFailureRollsBackEventCreation(): void
    {
        $this->db->executeStatement("CREATE TRIGGER fail_recipient BEFORE INSERT ON notification_user_state BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
        try { $this->create(); self::fail('Expected synthetic write failure'); }
        catch (\Doctrine\DBAL\Exception\DriverException) {}
        self::assertSame(0, (int) $this->db->fetchOne('SELECT COUNT(*) FROM notification'));
    }

    public function testPersonalStateIsIndependentAndRetriesPreserveFirstTimes(): void
    {
        $id = $this->create();
        $this->db->insert('notification_user_state', ['notification_id' => $id, 'user_id' => 2, 'auto_archive_at' => '2027-01-03 12:00:00']);
        self::assertTrue($this->store->mark(1, [$id], 'read'));
        $first = $this->store->inbox(1, 'active', 1, 25)['items'][0]['read_at'];
        $this->now = $this->now->modify('+1 hour'); $this->store->mark(1, [$id], 'read');
        self::assertSame($first, $this->store->inbox(1, 'active', 1, 25)['items'][0]['read_at']);
        self::assertSame(1, $this->store->inbox(2, 'active', 1, 25)['unread_count']);
        $this->store->mark(1, [$id], 'unread'); $this->store->mark(1, [$id], 'archive');
        self::assertSame(0, $this->store->inbox(1, 'active', 1, 25)['unread_count']);
        self::assertNull($this->store->inbox(1, 'archived', 1, 25)['items'][0]['read_at']);
        self::assertSame(1, $this->store->inbox(2, 'active', 1, 25)['total']);
        self::assertFalse($this->store->mark(1, [$id, 999], 'read'));
        self::assertNull($this->store->inbox(1, 'archived', 1, 25)['items'][0]['read_at']);
    }

    public function testThirtyDayBoundaryArchivesReadAndUnreadUsingPortalTime(): void
    {
        $a = $this->create(); $b = $this->create('9900000000000000002');
        $this->store->mark(1, [$a], 'read');
        $this->now = new \DateTimeImmutable('2027-01-03T11:59:59Z');
        self::assertSame(2, $this->store->inbox(1, 'active', 1, 25)['total']);
        $this->now = $this->now->modify('+1 second');
        self::assertSame(0, $this->store->inbox(1, 'active', 1, 25)['unread_count']);
        $archived = $this->store->inbox(1, 'archived', 1, 25);
        self::assertSame(2, $archived['total']);
        self::assertNull($archived['items'][0]['read_at']);
        self::assertSame('2027-01-03T12:00:00Z', $archived['items'][0]['archived_at']);
        self::assertSame(0, $this->store->archiveDue());
        self::assertSame(2, (int) $this->db->fetchOne('SELECT COUNT(*) FROM notification'));
    }

    public function testRestoreResetsDeadlineOnceWithoutChangingReadState(): void
    {
        $id = $this->create();
        $this->now = $this->now->modify('+31 days');
        $this->store->mark(1, [$id], 'restore'); // Lazy expiry, then restore.
        $row = $this->store->inbox(1, 'active', 1, 25)['items'][0];
        self::assertNull($row['read_at']); self::assertNull($row['archived_at']);
        self::assertSame('2027-02-03T12:00:00Z', $row['auto_archive_at']);
        $this->now = $this->now->modify('+1 day'); $this->store->mark(1, [$id], 'restore');
        self::assertSame($row['auto_archive_at'], $this->store->inbox(1, 'active', 1, 25)['items'][0]['auto_archive_at']);
    }

    public function testPaginationUsesStableNewestFirstOrderAndGlobalUnreadCount(): void
    {
        $ids = [];
        foreach (['1', '2', '3'] as $ext) $ids[] = $this->create($ext);
        $first = $this->store->inbox(1, 'active', 1, 2);
        self::assertSame([$ids[2], $ids[1]], array_column($first['items'], 'id'));
        self::assertSame(3, $first['unread_count']);
        $this->store->mark(1, [$ids[2]], 'read');
        self::assertSame([$ids[0]], array_column($this->store->inbox(1, 'active', 2, 2)['items'], 'id'));
        self::assertSame(2, $this->store->inbox(1, 'active', 1, 2)['unread_count']);
    }

    public function testArchiveCommandPreservesUnreadAndHistory(): void
    {
        $this->create(); $this->now = $this->now->modify('+30 days');
        $tester = new CommandTester(new ArchiveNotificationsCommand($this->store));
        self::assertSame(0, $tester->execute([]));
        self::assertStringContainsString('Archived 1', $tester->getDisplay());
        self::assertNull($this->store->inbox(1, 'archived', 1, 25)['items'][0]['read_at']);
    }

    public function testArrivalCursorIncludesArchivedRowsAndIsPrivateToRecipient(): void
    {
        $first = $this->create(); $latest = $this->create('9900000000000000002');
        $this->store->mark(1, [$latest], 'archive');
        $inbox = $this->store->inbox(1, 'active', 1, 1);
        self::assertSame($first, $inbox['items'][0]['id']);
        self::assertSame($latest, $inbox['latest_id']);
        self::assertSame(0, $this->store->inbox(2, 'active', 1, 25)['latest_id']);
        $this->store->mark(1, [$latest], 'restore');
        self::assertSame($latest, $this->store->inbox(1, 'active', 1, 25)['latest_id']);
    }
}

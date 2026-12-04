<?php
namespace App\Tests\Service;

use App\Entity\{Employee, HKCleanings, ServiceJob, TransactionCategory, Unit, User};
use App\Service\CompletionNotification;
use PHPUnit\Framework\TestCase;

final class CompletionNotificationTest extends TestCase
{
    private function id(object $entity, int $id): void { (new \ReflectionProperty($entity, 'id'))->setValue($entity, $id); }

    public function testCleanerPayloadUsesNamesNotesAndExplicitTimezone(): void
    {
        $employee = (new Employee())->setShortName('Cleaner test'); $this->id($employee, 9);
        $actor = (new User())->setEmployee($employee); $this->id($actor, 20);
        $unit = (new Unit())->setUnitName('Synthetic unit'); $this->id($unit, 12);
        $hk = (new HKCleanings())->setUnit($unit)->setDoneByEmployee($employee)->setDoneByUser($actor)->setStatus('done');
        $this->id($hk, 42);
        $hk->setCompletionRecordedAt(new \DateTimeImmutable('2026-12-03T20:00:00Z'));
        $event = CompletionNotification::payload($hk, 'cleaner notes', 'local');
        self::assertMatchesRegularExpression('/^cleaning:42:[a-f0-9]{32}$/', $event['event_id']);
        self::assertNotSame($event['event_id'], CompletionNotification::payload($hk, 'cleaner notes', 'local')['event_id']);
        self::assertSame('2026-12-03T15:00:00-05:00', $event['done_at']);
        self::assertSame('Cleaner test', $event['performed_by_name']);
        self::assertSame('cleaner notes', $event['worker_notes']);
        self::assertFalse(CompletionNotification::suppressed($hk));
    }

    public function testAdminAndUnknownActorsAreSuppressedForBothTypes(): void
    {
        $actor = (new User())->setRoles(['ROLE_ADMIN']);
        $hk = (new HKCleanings())->setDoneByUser($actor);
        self::assertTrue(CompletionNotification::suppressed($hk));
        self::assertTrue(CompletionNotification::suppressed(new HKCleanings()));
        $unit = (new Unit())->setUnitName('Synthetic'); $this->id($unit, 12);
        $job = new ServiceJob($unit, new TransactionCategory(), new \DateTimeImmutable(), 'Test');
        $job->complete($actor); $this->id($job, 42);
        self::assertTrue(CompletionNotification::suppressed($job));
        self::assertStringStartsWith('service_job:42:', CompletionNotification::payload($job, null, 'local')['event_id']);
    }
}

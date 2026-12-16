<?php

namespace App\Tests\Service;

use App\Entity\Employee;
use App\Entity\HKCleanings;
use App\Service\Document\DocumentUploadService;
use App\Service\HKCleaningBookingSyncPolicy;
use App\Service\HKCleaningManager;
use App\Service\HKCleaningRateResolver;
use Doctrine\DBAL\Connection;
use Doctrine\ORM\EntityManagerInterface;
use PHPUnit\Framework\TestCase;

final class HKCleaningManagerCompletionTest extends TestCase
{
    public function testExplicitCompletionRecordsActorTimeAndDoneStatus(): void
    {
        $cleaning = (new HKCleanings())->setStatus(HKCleanings::STATUS_PENDING);
        $cleaner = new Employee();

        $manager = $this->managerExpectingCompletionPersistence($cleaning);
        $manager->expects(self::once())
            ->method('markDoneAndCreateTransaction')
            ->with($cleaning)
            ->willReturn(['transactionSuppressed' => true]);

        $result = $manager->completeCleaning($cleaning, $cleaner);

        self::assertSame(HKCleanings::STATUS_DONE, $cleaning->getStatus());
        self::assertSame($cleaner, $cleaning->getDoneByEmployee());
        self::assertInstanceOf(\DateTimeInterface::class, $cleaning->getDoneAt());
        self::assertTrue($result['transactionSuppressed']);
    }

    public function testRepeatedCompletionDoesNotOverwriteExistingAuditFields(): void
    {
        $firstCleaner = new Employee();
        $secondCleaner = new Employee();
        $completedAt = new \DateTimeImmutable('2026-09-16 10:00:00', new \DateTimeZone('America/Cancun'));
        $cleaning = (new HKCleanings())
            ->setStatus(HKCleanings::STATUS_DONE)
            ->setDoneByEmployee($firstCleaner)
            ->setDoneAt($completedAt);

        $manager = $this->managerExpectingCompletionPersistence($cleaning);
        $manager->expects(self::once())
            ->method('markDoneAndCreateTransaction')
            ->willReturn([]);

        $manager->completeCleaning($cleaning, $secondCleaner);

        self::assertSame($firstCleaner, $cleaning->getDoneByEmployee());
        self::assertSame($completedAt, $cleaning->getDoneAt());
    }


    public function testBookingSynchronizationPreservesCancelledCleaningDetails(): void
    {
        $unit = (new \App\Entity\Unit())->setCity('Tulum');
        (new \ReflectionProperty(\App\Entity\Unit::class, 'id'))->setValue($unit, 1);
        $cleaning = (new HKCleanings())->setUnit($unit)->setStatus('cancelled')->setAssignNotes('Keep manual notes');
        $booking = (new \App\Entity\AllBookings())->setUnitId(1)->setCheckOut(new \DateTimeImmutable('2026-11-23'))
            ->setGuestType('airbnb_guest')->setStatus('Past');
        $units = $this->createMock(\Doctrine\ORM\EntityRepository::class);
        $units->method('find')->willReturn($unit);
        $cleanings = $this->createMock(\Doctrine\ORM\EntityRepository::class);
        $cleanings->method('findOneBy')->willReturn($cleaning);
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('getRepository')->willReturnCallback(static fn ($class) => $class === \App\Entity\Unit::class ? $units : $cleanings);
        $em->method('getConnection')->willReturn($this->createMock(Connection::class));
        $em->expects(self::never())->method('flush');
        $manager = $this->getMockBuilder(HKCleaningManager::class)->setConstructorArgs([
            $em, $this->createMock(HKCleaningRateResolver::class), $this->createMock(DocumentUploadService::class), new HKCleaningBookingSyncPolicy(),
        ])->onlyMethods(['bulkCreate', 'deleteTransactionForCleaning'])->getMock();
        $manager->expects(self::never())->method('bulkCreate');
        $manager->expects(self::once())->method('deleteTransactionForCleaning')->with($cleaning);
        $manager->syncCheckoutCleaningForBooking($booking);
        self::assertSame('cancelled', $cleaning->getStatus());
        self::assertSame('Keep manual notes', $cleaning->getAssignNotes());
    }

    public function testBookingSyncOmitsAssignmentNotesEvenWhenReservationHasNotes(): void
    {
        $unit = (new \App\Entity\Unit())->setCity('Tulum');
        (new \ReflectionProperty(\App\Entity\Unit::class, 'id'))->setValue($unit, 1);
        $cleaning = (new HKCleanings())->setUnit($unit)->setStatus('pending')->setAssignNotes('Keep manual notes');
        $booking = (new \App\Entity\AllBookings())->setUnitId(1)->setCheckOut(new \DateTimeImmutable('2026-11-23'))
            ->setNotes('Private booking details')->setGuestType('airbnb_guest')->setStatus('Past');
        $units = $this->createMock(\Doctrine\ORM\EntityRepository::class);
        $units->method('find')->willReturn($unit);
        $cleanings = $this->createMock(\Doctrine\ORM\EntityRepository::class);
        $cleanings->method('findOneBy')->willReturn($cleaning);
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('getRepository')->willReturnCallback(static fn ($class) => $class === \App\Entity\Unit::class ? $units : $cleanings);
        $em->method('getConnection')->willReturn($this->createMock(Connection::class));
        $em->expects(self::never())->method('flush');
        $manager = $this->getMockBuilder(HKCleaningManager::class)->setConstructorArgs([
            $em, $this->createMock(HKCleaningRateResolver::class), $this->createMock(DocumentUploadService::class), new HKCleaningBookingSyncPolicy(),
        ])->onlyMethods(['bulkCreate', 'deleteTransactionForCleaning'])->getMock();
        $manager->expects(self::once())->method('bulkCreate')
            ->with(self::callback(static fn (array $items): bool => !array_key_exists('notes', $items[0])))
            ->willReturn(['created' => 0, 'skipped' => 1, 'ledgerCreated' => 0]);
        $manager->expects(self::once())->method('deleteTransactionForCleaning')->with($cleaning);
        $manager->syncCheckoutCleaningForBooking($booking);
        self::assertSame('pending', $cleaning->getStatus());
        self::assertSame('Keep manual notes', $cleaning->getAssignNotes());
    }

    public function testNewCompletionSeparatesDefaultCleanerFromAuthenticatedAdmin(): void
    {
        $unit = (new \App\Entity\Unit())->setCity('Playa del Carmen');
        (new \ReflectionProperty(\App\Entity\Unit::class, 'id'))->setValue($unit, 7);
        $cleaning = (new HKCleanings())->setUnit($unit)->setCity('Playa del Carmen');
        $rosario = (new Employee())->setShortName('Rosario');
        $admin = (new \App\Entity\User())->setRoles(['ROLE_ADMIN']);
        $defaults = $this->createMock(\App\Service\CheckoutCleaningDefaults::class);
        $defaults->expects(self::once())->method('resolve')->with($cleaning, null)->willReturn($rosario);
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('getConnection')->willReturn($this->createMock(Connection::class));
        $manager = $this->getMockBuilder(HKCleaningManager::class)->setConstructorArgs([
            $em, $this->createMock(HKCleaningRateResolver::class), $this->createMock(DocumentUploadService::class),
            new HKCleaningBookingSyncPolicy(), $defaults,
        ])->onlyMethods(['markDoneAndCreateTransaction'])->getMock();
        $manager->method('markDoneAndCreateTransaction')->willReturn([]);
        $manager->completeCleaning($cleaning, null, $admin, true);
        self::assertSame($rosario, $cleaning->getDoneByEmployee());
        self::assertSame($admin, $cleaning->getDoneByUser());
        self::assertSame('UTC', $cleaning->getCompletionRecordedAt()->getTimezone()->getName());
        $at = $cleaning->getCompletionRecordedAt();
        $manager->completeCleaning($cleaning, new Employee(), new \App\Entity\User(), false);
        self::assertSame($rosario, $cleaning->getDoneByEmployee());
        self::assertSame($admin, $cleaning->getDoneByUser());
        self::assertSame($at, $cleaning->getCompletionRecordedAt());
    }

    public function testHistoricalDoneCleaningIsNotBackfilledWithTheCurrentUser(): void
    {
        $cleaning = (new HKCleanings())->setStatus('done')->setDoneAt(new \DateTimeImmutable('2026-11-01'));
        $manager = $this->managerExpectingCompletionPersistence($cleaning);
        $manager->method('markDoneAndCreateTransaction')->willReturn([]);
        $manager->completeCleaning($cleaning, null, new \App\Entity\User(), false);
        self::assertNull($cleaning->getDoneByUser());
        self::assertNull($cleaning->getCompletionRecordedAt());
    }

    public function testChecklistRecordsSubmitterSeparatelyFromDefaultPerformerAndPreservesRetryAudit(): void
    {
        $unit = (new \App\Entity\Unit())->setCity('Tulum');
        (new \ReflectionProperty(\App\Entity\Unit::class, 'id'))->setValue($unit, 7);
        $cleaning = (new HKCleanings())->setUnit($unit)->setCity('Tulum');
        (new \ReflectionProperty(HKCleanings::class, 'id'))->setValue($cleaning, 42);
        $jovita = (new Employee())->setShortName('Jovita');
        $submitter = new Employee();
        $actor = (new \App\Entity\User())->setRoles(['ROLE_ADMIN']);
        $defaults = $this->createMock(\App\Service\CheckoutCleaningDefaults::class);
        $defaults->expects(self::once())->method('resolve')->with($cleaning, $submitter)->willReturn($jovita);
        $repo = $this->createMock(\Doctrine\ORM\EntityRepository::class);
        $repo->method('findOneBy')->willReturn(null);
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('getConnection')->willReturn($this->createMock(Connection::class));
        $em->method('getRepository')->with(\App\Entity\HKCleaningChecklist::class)->willReturn($repo);
        $em->method('persist')->willReturnCallback(static function ($entity) use ($submitter) {
            if ($entity instanceof \App\Entity\HKCleaningChecklist) self::assertSame($submitter, $entity->getCleaner());
        });
        $manager = $this->getMockBuilder(HKCleaningManager::class)->setConstructorArgs([
            $em, $this->createMock(HKCleaningRateResolver::class), $this->createMock(DocumentUploadService::class),
            new HKCleaningBookingSyncPolicy(), $defaults,
        ])->onlyMethods(['markDoneAndCreateTransaction'])->getMock();
        $manager->method('markDoneAndCreateTransaction')->willReturn([]);
        $manager->completeWithChecklist($cleaning, $submitter, [], 'Notes', [], $actor);
        self::assertSame($jovita, $cleaning->getDoneByEmployee());
        self::assertSame($actor, $cleaning->getDoneByUser());
        $at = $cleaning->getCompletionRecordedAt();
        $manager->completeWithChecklist($cleaning, $submitter, [], 'Notes', [], new \App\Entity\User());
        self::assertSame($actor, $cleaning->getDoneByUser());
        self::assertSame($at, $cleaning->getCompletionRecordedAt());
    }

    public function testAuthenticatedCleanerOverridesDefaultAndPreviousPerformer(): void
    {
        $employee = (new Employee())->setShortName('Actual cleaner');
        $actor = (new \App\Entity\User())->setRoles(['ROLE_EMPLOYEE'])->setEmployee($employee);
        $cleaning = (new HKCleanings())->setCleaningType('Refresh')->setDoneByEmployee(new Employee());
        $manager = $this->managerExpectingCompletionPersistence($cleaning);
        $manager->method('markDoneAndCreateTransaction')->willReturn([]);
        $manager->completeCleaning($cleaning, null, $actor);
        self::assertSame($employee, $cleaning->getDoneByEmployee());
        self::assertSame($actor, $cleaning->getDoneByUser());
        self::assertSame('America/Cancun', $cleaning->getDoneAt()->getTimezone()->getName());
    }

    private function managerExpectingCompletionPersistence(HKCleanings $cleaning): HKCleaningManager
    {
        $connection = $this->createMock(Connection::class);
        $entityManager = $this->createMock(EntityManagerInterface::class);
        $entityManager->method('getConnection')->willReturn($connection);
        $entityManager->expects(self::once())->method('persist')->with($cleaning);
        $entityManager->expects(self::once())->method('flush');

        return $this->getMockBuilder(HKCleaningManager::class)
            ->setConstructorArgs([
                $entityManager,
                $this->createMock(HKCleaningRateResolver::class),
                $this->createMock(DocumentUploadService::class),
                new HKCleaningBookingSyncPolicy(),
            ])
            ->onlyMethods(['markDoneAndCreateTransaction'])
            ->getMock();
    }
}

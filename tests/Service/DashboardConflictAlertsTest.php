<?php

namespace App\Tests\Service;

use App\Entity\AllBookings;
use App\Entity\IcalEvent;
use App\Entity\User;
use App\Service\AlertStateStore;
use App\Service\DashboardAlertsService;
use App\Service\ServicesPaymentStatusService;
use Doctrine\DBAL\DriverManager;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\EntityRepository;
use Doctrine\ORM\Query;
use Doctrine\ORM\QueryBuilder;
use PHPUnit\Framework\TestCase;

final class DashboardConflictAlertsTest extends TestCase
{
    public function testConflictDismissalIsScopedAndChangedEvidenceReappearsWithoutMutatingBookings(): void
    {
        $booking = $this->createMock(AllBookings::class);
        $booking->method('getId')->willReturn(42);
        $booking->method('getUnitId')->willReturn(7);
        $booking->method('getSource')->willReturn('Private');
        $booking->method('getDateSyncStatus')->willReturn('conflict');
        $booking->method('getCheckIn')->willReturn(new \DateTime('2026-11-01'));
        $checkout = new \DateTime('2026-11-05');
        $booking->method('getCheckOut')->willReturnCallback(static fn () => $checkout);
        $booking->expects(self::never())->method('setDateSyncStatus');
        $booking->expects(self::never())->method('setCheckOut');

        $candidates = [$booking];
        $query = $this->createMock(Query::class);
        $query->method('getResult')->willReturnCallback(static function () use (&$candidates) { return $candidates; });
        $em = $this->createMock(EntityManagerInterface::class);
        $em->expects(self::never())->method('flush');
        $builder = $this->getMockBuilder(QueryBuilder::class)->setConstructorArgs([$em])->onlyMethods(['getQuery'])->getMock();
        $builder->select('b')->from(AllBookings::class, 'b');
        $builder->method('getQuery')->willReturn($query);
        $bookings = $this->createMock(EntityRepository::class);
        $bookings->method('createQueryBuilder')->willReturn($builder);
        $events = $this->createMock(EntityRepository::class);
        $em->method('getRepository')->willReturnMap([[AllBookings::class, $bookings], [IcalEvent::class, $events]]);
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $db->executeStatement('CREATE TABLE alert_user_state (user_id INT, occurrence_key VARCHAR(191), read_at DATETIME, dismissed_at DATETIME, PRIMARY KEY(user_id, occurrence_key))');
        $store = new AlertStateStore($db);
        $service = new DashboardAlertsService($em, $this->createMock(ServicesPaymentStatusService::class), $store);
        $build = (new \ReflectionMethod($service, 'buildIcalConflictAlerts'));
        $actor = new User();
        (new \ReflectionProperty(User::class, 'id'))->setValue($actor, 1);
        $other = new User();
        (new \ReflectionProperty(User::class, 'id'))->setValue($other, 2);
        $alerts = $build->invoke($service, $actor);
        self::assertCount(1, $alerts);
        $key = $alerts[0]['occurrenceKey'];
        self::assertStringContainsString('b.dateSyncStatus IN', $builder->getDQL());
        $store->mark(1, [$key], 'read');
        self::assertCount(1, $build->invoke($service, $actor));
        $store->mark(1, [$key], 'dismiss');
        self::assertSame([], $build->invoke($service, $actor));
        self::assertCount(1, $build->invoke($service, $other));
        $checkout->modify('+1 day');
        self::assertCount(1, $build->invoke($service, $actor));
        self::assertNotSame($key, $build->invoke($service, $actor)[0]['occurrenceKey']);
        // An edited Airbnb stay can still carry yesterday's persisted conflict flag.
        $airbnb = new AllBookings();
        (new \ReflectionProperty(AllBookings::class, 'id'))->setValue($airbnb, 1472);
        $airbnb->setUnitId(7)->setSource('Airbnb')->setConfirmationCode('HM1234567')
            ->setDateSyncStatus('conflict')->setCheckIn(new \DateTime('2026-12-01'))
            ->setCheckOut(new \DateTime('2026-12-11'));
        $event = (new IcalEvent())->setReservationCode('HM1234567')
            ->setDtstart(new \DateTime('2026-12-01'))->setDtend(new \DateTime('2026-12-11'));
        $events->method('findBy')->with(['unit' => 7, 'reservationCode' => 'HM1234567'], null, 2)
            ->willReturn([$event]);
        $candidates = [$airbnb];
        self::assertSame([], $build->invoke($service, $other));
        self::assertSame('conflict', $airbnb->getDateSyncStatus());
        $airbnb->setCheckOut(new \DateTime('2026-12-14'));
        self::assertSame('date_mismatch', $build->invoke($service, $other)[0]['conflictType']);
        $airbnb->setCheckOut(new \DateTime('2026-12-11'))->setOverlapWarning(true);
        self::assertSame('overlap', $build->invoke($service, $other)[0]['conflictType']);
        $candidates = []; // Corrected/matched records no longer satisfy the existing query.
        self::assertSame([], $build->invoke($service, $other));
    }
}

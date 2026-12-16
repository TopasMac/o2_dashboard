<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Entity\AllBookings;
use App\EventListener\FrontDeskBookingListener;
use App\Service\{NotificationClock, NotificationStore};
use App\Tests\Support\NotificationDatabase;
use Doctrine\ORM\{EntityManager, EntityManagerInterface, Events, ORMSetup};
use Doctrine\ORM\Tools\SchemaTool;
use Doctrine\ORM\Event\{PostPersistEventArgs, PostUpdateEventArgs};
use Doctrine\ORM\UnitOfWork;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

final class FrontDeskBookingNotificationTest extends TestCase
{
    private NotificationStore $store;
    private FrontDeskBookingListener $listener;
    private EntityManagerInterface $em;

    protected function setUp(): void
    {
        $this->store = new NotificationStore(NotificationDatabase::create(), new NotificationClock());
        $this->listener = new FrontDeskBookingListener($this->store, 1, new NullLogger());
        $this->em = $this->createMock(EntityManagerInterface::class);
    }

    private function booking(int $id, string $unit = 'IT_001', ?int $unitId = 9): AllBookings
    {
        $booking = (new AllBookings())->setUnitId($unitId)->setUnitName($unit)->setSource('Airbnb')->setGuestType('Airbnb_guest')
            ->setGuestName('Synthetic Guest')->setGuests(3)->setStatus('Upcoming')
            ->setCheckIn(new \DateTimeImmutable('2027-11-22'))->setCheckOut(new \DateTimeImmutable('2027-12-02'));
        (new \ReflectionProperty($booking, 'id'))->setValue($booking, $id);
        return $booking;
    }

    public function testAllSpecifiedUnitsReceiveOnePrivateHighAlertPerBooking(): void
    {
        $units = ['CentralPark_022','IT_001','Kuxtal_203','Lagunas_102b','Mayakoba_102C','MyMenesse_203',
            'MyMenesse_506','SeaTowers_101','Singular_111','Veranto_209','Xifra_4C','Xifra_5A','Xifra_5C'];
        $ids = [8, 9, 26, 27, 51, 19, 25, 14, 2, 30, 53, 46, 54];
        foreach ($units as $i => $unit) {
            $booking = $this->booking($i + 1, $unit, $ids[$i]);
            if ($i % 2) $booking->setSource('Private')->setGuestType('Previous');
            $args = new PostPersistEventArgs($booking, $this->em);
            $this->listener->postPersist($args);
            $this->listener->postPersist($args);
        }
        $inbox = $this->store->inbox(1, 'active', 1, 25);
        self::assertSame(13, $inbox['high_count']);
        self::assertSame(13, $inbox['unread_count']);
        self::assertSame(0, $this->store->inbox(2, 'active', 1, 25)['total']);
        $row = $inbox['items'][0];
        self::assertSame('New Booking', $row['title']);
        self::assertSame('Copy', $row['action_label']);
        self::assertEmpty($row['action_url']);
        self::assertSame('2027-12-02', $row['payload']['check_out']);
        self::assertSame(3, $row['payload']['guests']);
    }

    public function testRenamedUnitMatchesByIdAndKeepsItsDisplayName(): void
    {
        $this->listener->postPersist(new PostPersistEventArgs($this->booking(1, 'Renamed Unit', 9), $this->em));
        $payload = $this->store->inbox(1, 'active', 1, 25)['items'][0]['payload'];
        self::assertSame(9, $payload['unit_id']);
        self::assertSame('Renamed Unit', $payload['unit_name']);
    }

    public function testNoOwnerNonReservationOtherUnitOrOrdinaryEdit(): void
    {
        foreach ([$this->booking(1, 'IT_001', 999), $this->booking(8, 'IT_001', null), $this->booking(2)->setGuestType(' OwNeR '),
            $this->booking(3)->setGuestType('Hold'), $this->booking(4)->setGuestType('Block'),
            $this->booking(5)->setStatus('Cancelled'), $this->booking(6)->setGuestName('Missing email')] as $booking) {
            $this->listener->postPersist(new PostPersistEventArgs($booking, $this->em));
        }
        $this->update($this->booking(7), ['status' => ['Upcoming', 'Ongoing']]);
        self::assertSame(0, $this->store->inbox(1, 'active', 1, 25)['total']);
    }

    public function testConfirmationAndCompletedCalendarPlaceholder(): void
    {
        $changes = ['confirmedAt' => [null, new \DateTimeImmutable()]];
        $this->update($this->booking(1)->setGuestType('New'), $changes);
        $this->update($this->booking(2)->setGuestType('owner'), $changes);
        $this->update($this->booking(3), ['guestName' => ['Missing email', 'Synthetic Guest']]);
        self::assertSame(2, $this->store->inbox(1, 'active', 1, 25)['high_count']);
    }

    public function testRealFlushAndRollbackUseTheSameTransaction(): void
    {
        $db = NotificationDatabase::create();
        $db->setNestTransactionsWithSavepoints(true);
        $store = new NotificationStore($db, new NotificationClock());
        $em = new EntityManager($db, ORMSetup::createAttributeMetadataConfiguration([], true));
        $em->getEventManager()->addEventListener([Events::postPersist, Events::postUpdate],
            new FrontDeskBookingListener($store, 1, new NullLogger()));
        $db->executeStatement('CREATE TABLE ical_events (id INTEGER PRIMARY KEY)');
        (new SchemaTool($em))->createSchema([$em->getClassMetadata(AllBookings::class)]);
        $booking = (new AllBookings())->setUnitId(9)->setUnitName('IT_001')->setGuestType('Hold')->setStatus('Active')
            ->setSource('Owners2')->setGuestName('Synthetic Guest')->setGuests(2)->setCity('Tulum')
            ->setBookingDate(new \DateTimeImmutable('2027-01-01'))->setConfirmationCode('SYNTHETIC')
            ->setCheckIn(new \DateTimeImmutable('2027-11-13'))->setCheckOut(new \DateTimeImmutable('2027-11-20'))
            ->setDays(7)->setPayout(0)->setTaxPercent(0)->setTaxAmount(0)->setNetPayout(0)
            ->setCommissionPercent(0)->setCommissionValue(0)->setClientIncome(0)->setO2Total(0);
        $db->beginTransaction();
        $em->persist($booking);
        $em->flush();
        self::assertSame(0, $store->inbox(1, 'active', 1, 25)['total']);
        $booking->setGuestType('New')->setStatus('Upcoming')->setConfirmedAt(new \DateTimeImmutable());
        $em->flush();
        self::assertSame(1, $store->inbox(1, 'active', 1, 25)['high_count']);
        $db->rollBack();
        self::assertSame(0, $store->inbox(1, 'active', 1, 25)['total']);
    }

    private function update(AllBookings $booking, array $changes): void
    {
        $em = $this->createMock(EntityManagerInterface::class);
        $uow = $this->createMock(UnitOfWork::class);
        $uow->method('getEntityChangeSet')->willReturn($changes);
        $em->method('getUnitOfWork')->willReturn($uow);
        $this->listener->postUpdate(new PostUpdateEventArgs($booking, $em));
    }
}

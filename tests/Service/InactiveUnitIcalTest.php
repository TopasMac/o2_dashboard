<?php

namespace App\Tests\Service;

use App\Command\ICalSync\SyncIcalCommand;
use App\Repository\UnitRepository;
use Symfony\Component\Console\Tester\CommandTester;
use App\Controller\Api\ICal\IcalExportController;
use App\Entity\{AllBookings, IcalEvent, Unit};
use App\Repository\IcalEventRepository;
use App\Service\{AlertStateStore, DashboardAlertsService, ServicesPaymentStatusService};
use App\Service\ICal\{BookingIcalReconcileService, IcalSyncService, O2PrivateIcalExportService};
use Doctrine\DBAL\DriverManager;
use Doctrine\ORM\{EntityManager, EntityManagerInterface, EntityRepository, ORMSetup};
use Doctrine\ORM\Tools\SchemaTool;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Contracts\HttpClient\HttpClientInterface;

final class InactiveUnitIcalTest extends TestCase
{
    public function testPrivateFeedUsesHausInAndKeepsEncodedToken(): void
    {
        self::assertSame('https://dashboard.myhausin.com/ical/export/unit/42.ics?token=a%2Bb%2F',
            IcalSyncService::privateFeedUrl(42, 'a+b/'));
    }

    public function testSyncTimeBelongsOnlyToTheSameUnitAndFeed(): void
    {
        $dir = sys_get_temp_dir().'/ical-'.bin2hex(random_bytes(10));
        $receipts = new \App\Service\ICal\UnitSyncReceipt($dir);
        try {
            $receipts->record(7, 'private-example');
            self::assertNotNull($receipts->lastSuccess(7, 'private-example'));
            self::assertNull($receipts->lastSuccess(7, 'replacement'));
            self::assertNull($receipts->lastSuccess(8, 'private-example'));
            self::assertStringNotContainsString('private-example', file_get_contents($dir.'/7.json'));
        } finally {
            if (is_file($dir.'/7.json')) unlink($dir.'/7.json');
            if (is_dir($dir)) rmdir($dir);
        }
    }

    public function testScheduledSyncExcludesInactiveFeeds(): void
    {
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $em = new EntityManager($db, ORMSetup::createAttributeMetadataConfiguration([], true));
        $db->executeStatement('CREATE TABLE Unit (id INTEGER PRIMARY KEY, private_ical_enabled INTEGER DEFAULT 1, status TEXT, airbnb_ical TEXT)');
        $db->insert('Unit', ['id' => 1, 'status' => 'Inactive', 'airbnb_ical' => 'https://example.invalid/feed']);
        $units = $this->createStub(UnitRepository::class);
        $query = $em->createQueryBuilder()->select('icalUnit.id')->from(Unit::class, 'icalUnit');
        $units->method('createQueryBuilder')->willReturn($query);
        $sync = $this->createMock(IcalSyncService::class);
        $sync->expects(self::never())->method('syncUnit');
        $command = new CommandTester(new SyncIcalCommand($units, $sync));
        self::assertSame(0, $command->execute([]));
        // Reuse the command's query to check positive cases without writing run metrics.
        foreach ([2 => 'Onboarding', 3 => 'Active', 4 => null] as $id => $status) {
            $db->insert('Unit', ['id' => $id, 'status' => $status, 'airbnb_ical' => 'https://example.invalid/feed']);
        }
        $db->insert('Unit', ['id'=>6, 'status'=>'Active', 'private_ical_enabled'=>0, 'airbnb_ical'=>'https://example.invalid/feed']);
        $db->insert('Unit', ['id' => 5, 'status' => 'Active', 'airbnb_ical' => '']);
        self::assertEqualsCanonicalizing([2, 3, 4], $query->getQuery()->getSingleColumnResult());
    }

    public function testDirectSyncSkipsInactiveBeforeHttpAndKeepsUrl(): void
    {
        $unit = (new Unit())->setStatus(' Inactive ')->setAirbnbIcal('https://example.invalid/feed');
        $http = $this->createMock(HttpClientInterface::class);
        $http->expects(self::never())->method('request');
        $sync = new IcalSyncService($this->createStub(EntityManagerInterface::class), $this->createStub(IcalEventRepository::class), $http);
        self::assertSame('inactive', $sync->syncUnit($unit)['reason']);
        $unit->setStatus('Active')->setPrivateIcalEnabled(false);
        self::assertSame('disabled', $sync->syncUnit($unit)['reason']);
        self::assertSame('https://example.invalid/feed', $unit->getAirbnbIcal());
    }

    public function testExportRequiresEligibleStatusEvenWithValidTokenAndEnabledFlag(): void
    {
        $unit = (new Unit())->setIcalExportToken('test')->setPrivateIcalEnabled(true);
        $repo = $this->createStub(EntityRepository::class);
        $repo->method('find')->willReturn($unit);
        $em = $this->createStub(EntityManagerInterface::class);
        $em->method('getRepository')->willReturn($repo);
        $export = $this->createMock(O2PrivateIcalExportService::class);
        $export->expects(self::exactly(2))->method('buildForUnit')->willReturn('calendar');
        foreach (['INACTIVE' => 403, 'Onboarding' => 200, 'Active' => 200] as $status => $expected) {
            $unit->setStatus($status);
            $response = (new IcalExportController())->export(1, new Request(['token' => 'test']), $em, $export);
            self::assertSame($expected, $response->getStatusCode());
            self::assertSame('test', $unit->getIcalExportToken());
        }
    }

    private function calendarFixture(): EntityManager
    {
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $em = new EntityManager($db, ORMSetup::createAttributeMetadataConfiguration([], true));
        $db->executeStatement('CREATE TABLE Unit (id INTEGER PRIMARY KEY, private_ical_enabled INTEGER DEFAULT 1, status TEXT)');
        (new SchemaTool($em))->createSchema([$em->getClassMetadata(AllBookings::class), $em->getClassMetadata(IcalEvent::class)]);
        foreach ([1 => 'Inactive', 2 => 'Onboarding', 3 => 'Active'] as $id => $status) {
            $db->insert('Unit', ['id' => $id, 'status' => $status]);
            $db->insert('AllBookings', ['id' => $id, 'unit_id' => $id,
                'confirmation_code' => 'TEST'.$id, 'bookingDate' => '2029-01-01', 'source' => 'Private',
                'guestName' => 'Example', 'unit_name' => 'Test', 'city' => 'Test', 'guests' => 1, 'days' => 4,
                'payout' => 0, 'taxPercent' => 0, 'taxAmount' => 0, 'netPayout' => 0, 'commission_percent' => 0,
                'commission_value' => 0, 'clientIncome' => 0, 'o2Total' => 0,
                'status' => 'Upcoming', 'date_sync_status' => 'conflict',
                'checkIn' => date('Y-m-d'), 'checkOut' => date('Y-m-d', strtotime('+4 days'))]);
        }
        $db->insert('ical_events', [
            'unit_id' => 1, 'event_type' => 'reservation', 'reservation_code' => 'HM1234567',
            'dtstart' => '2030-01-01', 'dtend' => '2030-01-05', 'last_seen_at' => '2029-01-01',
            'created_at' => '2029-01-01', 'updated_at' => '2029-01-01',
        ]);
        return $em;
    }

    public function testStoredConflictsAreHiddenUntilReactivation(): void
    {
        $em = $this->calendarFixture();
        $db = $em->getConnection();
        $manager = $this->createStub(EntityManagerInterface::class);
        $manager->method('getRepository')->willReturnCallback(
            fn ($class) => new EntityRepository($em, $em->getClassMetadata($class))
        );
        $service = new DashboardAlertsService($manager, $this->createStub(ServicesPaymentStatusService::class), new AlertStateStore($db));
        $build = new \ReflectionMethod($service, 'buildIcalConflictAlerts');
        self::assertEqualsCanonicalizing([2, 3], array_column($build->invoke($service), 'unitId'));
        $db->update('Unit', ['status' => 'Active'], ['id' => 1]);
        self::assertEqualsCanonicalizing([1, 2, 3], array_column($build->invoke($service), 'unitId'));
        $db->update('Unit', ['private_ical_enabled'=>0], ['id'=>1]);
        self::assertEqualsCanonicalizing([2, 3], array_column($build->invoke($service), 'unitId'));
    }

    public function testReconciliationExcludesInactiveBookingsAndStoredEvents(): void
    {
        $em = $this->calendarFixture();
        $db = $em->getConnection();
        $events = $this->createStub(IcalEventRepository::class);
        $events->method('createQueryBuilder')->willReturnCallback(fn ($alias) => $em->createQueryBuilder()->select($alias)->from(IcalEvent::class, $alias));
        $service = new BookingIcalReconcileService($em, $events);
        $earliest = new \ReflectionMethod($service, 'getEarliestIcsStart');
        $db->update('Unit', ['status'=>'Active','private_ical_enabled'=>0], ['id'=>1]);
        self::assertNull($earliest->invoke($service, null));
        $create = new \ReflectionMethod($service, 'createMissingBookingsFromIcal');
        self::assertSame(0, $create->invoke($service, 1, null, null));
        self::assertSame(1, $db->fetchOne('SELECT COUNT(*) FROM ical_events'));
        $find = new \ReflectionMethod($service, 'findCandidateBookings');
        self::assertSame([], $find->invoke($service, 1, null, null));
        self::assertEqualsCanonicalizing([2, 3], array_map(fn ($b) => $b->getUnitId(), $find->invoke($service, null, null, null)));
    }
}

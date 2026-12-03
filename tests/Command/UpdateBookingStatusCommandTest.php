<?php

declare(strict_types=1);

namespace App\Tests\Command;

use App\Command\UpdateBookingStatusCommand;
use App\Entity\AllBookings;
use App\Service\HKCleaningManager;
use App\Service\ReservationStatus;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\DriverManager;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\EntityRepository;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Tester\CommandTester;

/** Executes the command's SQL against an isolated in-memory database; no local records or integrations. */
final class UpdateBookingStatusCommandTest extends TestCase
{
    private const AMOUNTS = [
        'payout' => 'Payout', 'cleaning_fee' => 'CleaningFee', 'tax_amount' => 'TaxAmount',
        'net_payout' => 'NetPayout', 'commission_base' => 'CommissionBase',
        'commission_value' => 'CommissionValue', 'client_income' => 'ClientIncome',
        'o2_total' => 'O2Total', 'room_fee' => 'RoomFee',
    ];
    private Connection $db;
    private EntityManagerInterface $em;
    private array $pending = [];

    protected function setUp(): void
    {
        $this->db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $columns = implode(', ', array_map(static fn ($column) => "$column REAL", array_keys(self::AMOUNTS)));
        $this->db->executeStatement("CREATE TABLE all_bookings (id INTEGER PRIMARY KEY, source TEXT, guest_type TEXT, status TEXT, check_in TEXT, check_out TEXT, hold_expires_at TEXT, confirmed_at TEXT, $columns)");
        $this->em = $this->createMock(EntityManagerInterface::class);
        $this->em->method('getConnection')->willReturn($this->db);
        $repository = $this->createMock(EntityRepository::class);
        $repository->method('find')->willReturnCallback(function ($id): ?AllBookings {
            $row = $this->db->fetchAssociative('SELECT * FROM all_bookings WHERE id = ?', [$id]);
            if (!$row) return null;
            $booking = (new AllBookings())->setSource($row['source'])->setGuestType($row['guest_type'])->setStatus($row['status']);
            (new \ReflectionProperty($booking, 'id'))->setValue($booking, (int) $id);
            foreach (['check_in' => 'CheckIn', 'check_out' => 'CheckOut', 'hold_expires_at' => 'HoldExpiresAt', 'confirmed_at' => 'ConfirmedAt'] as $column => $field) {
                $booking->{'set'.$field}($row[$column] === null ? null : new \DateTimeImmutable($row[$column], new \DateTimeZone(ReservationStatus::TIMEZONE)));
            }
            foreach (self::AMOUNTS as $column => $field) $booking->{'set'.$field}((float) $row[$column]);
            return $booking;
        });
        $this->em->method('getRepository')->with(AllBookings::class)->willReturn($repository);
        $this->em->method('persist')->willReturnCallback(function (AllBookings $booking): void {
            $this->pending[$booking->getId()] = $booking;
        });
        $this->em->method('flush')->willReturnCallback(function (): void {
            foreach ($this->pending as $id => $booking) {
                $values = ['status' => $booking->getStatus()];
                foreach (self::AMOUNTS as $column => $field) $values[$column] = $booking->{'get'.$field}();
                $this->db->update('all_bookings', $values, ['id' => $id]);
            }
            $this->pending = [];
        });
    }

    public function testExpiredAndDueHoldsCannotBeReactivatedOrKeepAmounts(): void
    {
        $future = $this->day('+10 days');
        foreach ([
            1 => ['source' => 'Private', 'status' => 'Expired', 'hold_expires_at' => null],
            2 => ['source' => 'Private', 'status' => 'Upcoming'],
            3 => ['source' => 'Owners2', 'status' => 'Active'],
            4 => ['source' => 'Airbnb', 'status' => 'Expired', 'hold_expires_at' => '2999-01-01 00:00:00'],
            5 => ['source' => 'Private', 'status' => 'Hold'],
            6 => ['source' => 'Private', 'status' => 'Ongoing', 'check_in' => $this->day('-2 days'), 'check_out' => $this->day('+2 days')],
            7 => ['source' => 'Private', 'status' => 'Past', 'check_in' => $this->day('-3 days'), 'check_out' => $this->day('-1 day')],
        ] as $id => $overrides) {
            $this->insert($id, $overrides + ['guest_type' => 'Hold', 'check_in' => $future, 'check_out' => $this->day('+12 days')]);
        }
        $hk = $this->createMock(HKCleaningManager::class);
        $hk->expects(self::never())->method('syncCheckoutCleaningForBooking');
        $hk->expects(self::never())->method('markDoneAndCreateTransaction');
        $tester = new CommandTester(new UpdateBookingStatusCommand($this->em, $hk));
        for ($run = 0; $run < 2; ++$run) {
            self::assertSame(0, $tester->execute([]));
            foreach ($this->db->fetchAllAssociative('SELECT * FROM all_bookings') as $row) {
                self::assertSame('Expired', $row['status'], 'Hold '.$row['id']);
                foreach (self::AMOUNTS as $column => $field) self::assertEquals(0, $row[$column], $column);
            }
        }
        self::assertNull($this->db->fetchOne('SELECT hold_expires_at FROM all_bookings WHERE id = 1'));
    }

    public function testConfirmedUnexpiredCancelledAndOrdinaryReservationsKeepExistingBehavior(): void
    {
        $fixtures = [
            1 => ['guest_type' => 'Hold', 'confirmed_at' => '2000-01-01 00:00:00'],
            2 => ['guest_type' => 'Hold', 'source' => 'Owners2', 'status' => 'Active', 'confirmed_at' => '2000-01-01 00:00:00'],
            3 => ['guest_type' => 'Hold', 'hold_expires_at' => '2999-01-01 00:00:00'],
            4 => ['guest_type' => 'Hold', 'status' => 'Cancelled'],
            5 => ['guest_type' => 'Hold', 'status' => 'Canceled'],
            6 => ['status' => 'Expired'], // An ordinary reservation is not an expired Hold.
            7 => ['guest_type' => 'Hold', 'hold_expires_at' => null],
        ];
        foreach ($fixtures as $id => $values) $this->insert($id, $values);
        $synced = [];
        $hk = $this->createMock(HKCleaningManager::class);
        $hk->method('syncCheckoutCleaningForBooking')->willReturnCallback(function (AllBookings $booking) use (&$synced): array {
            $synced[$booking->getId()] = $booking->getStatus();
            return ['created' => 0, 'removed' => 0];
        });
        $hk->expects(self::never())->method('markDoneAndCreateTransaction');
        self::assertSame(0, (new CommandTester(new UpdateBookingStatusCommand($this->em, $hk)))->execute([]));
        foreach ([1 => 'Upcoming', 2 => 'Active', 3 => 'Upcoming', 4 => 'Cancelled', 5 => 'Canceled', 6 => 'Upcoming', 7 => 'Upcoming'] as $id => $expected) {
            $row = $this->db->fetchAssociative('SELECT * FROM all_bookings WHERE id = ?', [$id]);
            self::assertSame($expected, $row['status']);
            foreach (self::AMOUNTS as $column => $field) self::assertEquals(125, $row[$column]);
        }
        self::assertSame([1 => 'Upcoming', 3 => 'Upcoming', 4 => 'Cancelled', 5 => 'Canceled', 6 => 'Upcoming', 7 => 'Upcoming'], $synced);
    }

    public function testDateCutoffsAndOwners2BlocksStillUseExistingSqlAndHousekeeping(): void
    {
        $dates = ReservationStatus::transitionDates();
        $this->insert(1, ['check_out' => $dates['lastDeparted'], 'check_in' => $this->day('-4 days')]);
        $this->insert(2, ['check_in' => $dates['lastArrived'], 'check_out' => $this->day('+2 days')]);
        $this->insert(3, ['check_in' => $this->day('+2 days'), 'check_out' => $this->day('+4 days')]);
        $this->insert(4, ['source' => 'Owners2', 'guest_type' => 'Block', 'status' => 'Active', 'check_out' => $this->day('-1 day')]);
        $this->insert(5, ['source' => 'Owners2', 'guest_type' => 'Block', 'status' => 'Active', 'check_out' => $dates['today']]);
        $this->insert(6, ['check_out' => '2026-01-01', 'check_in' => '2025-12-20']);
        $synced = [];
        $hk = $this->createMock(HKCleaningManager::class);
        $hk->method('syncCheckoutCleaningForBooking')->willReturnCallback(function (AllBookings $booking) use (&$synced): array {
            $synced[] = $booking->getId();
            return ['created' => 0, 'removed' => 0];
        });
        $hk->expects(self::never())->method('markDoneAndCreateTransaction');
        self::assertSame(0, (new CommandTester(new UpdateBookingStatusCommand($this->em, $hk)))->execute([]));
        self::assertSame(['Past', 'Ongoing', 'Upcoming', 'Past', 'Active', 'Past'], $this->db->fetchFirstColumn('SELECT status FROM all_bookings ORDER BY id'));
        self::assertSame([1, 2, 3, 4], $synced);
    }

    private function day(string $offset): string
    {
        return (new \DateTimeImmutable('today', new \DateTimeZone(ReservationStatus::TIMEZONE)))->modify($offset)->format('Y-m-d');
    }

    private function insert(int $id, array $overrides): void
    {
        $this->db->insert('all_bookings', $overrides + [
            'id' => $id, 'source' => 'Private', 'guest_type' => 'New', 'status' => 'Ongoing',
            'check_in' => $this->day('+10 days'), 'check_out' => $this->day('+12 days'),
            'hold_expires_at' => '2000-01-01 00:00:00', 'confirmed_at' => null,
        ] + array_fill_keys(array_keys(self::AMOUNTS), 125));
    }
}

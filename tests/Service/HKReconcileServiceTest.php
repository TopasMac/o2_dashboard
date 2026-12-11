<?php

namespace App\Tests\Service;

use App\Entity\HKCleanings;
use App\Entity\Unit;
use App\Service\HKReconcileService;
use Doctrine\DBAL\Connection;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\Query;
use Doctrine\ORM\QueryBuilder;
use PHPUnit\Framework\TestCase;

final class HKReconcileServiceTest extends TestCase
{
    public function testMonthViewUsesReservationFeeForCheckoutCharges(): void
    {
        $unit = (new Unit())->setCleaningFee(1050.0);
        (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, 1);
        $unit->setUnitName('IT_001')->setStatus('Alor')->setCity('Playa del Carmen');
        $checkout = (new HKCleanings())
            ->setUnit($unit)
            ->setCity('Playa del Carmen')
            ->setCheckoutDate(new \DateTimeImmutable('2026-11-05'))
            ->setCleaningType(HKCleanings::TYPE_CHECKOUT)
            ->setReportStatus(HKCleanings::REPORT_STATUS_REPORTED)
            ->setCleaningCost('250.00')
            ->setLaundryCost('50.00')
            ->setO2CollectedFee('900.00');

        $cleanings = [
            (clone $checkout)->setBookingId(1),
            (clone $checkout)->setBookingId(2),
            (clone $checkout)->setBookingId(3),
            (clone $checkout)->setBookingId(4)->setO2CollectedFee(null),
            (clone $checkout)->setBookingId(1)->setCleaningType(HKCleanings::TYPE_OWNER),
            (clone $checkout)->setBookingId(null),
            (clone $checkout)->setBookingId(5)->setBillTo(HKCleanings::BILL_TO_OWNERS2),
            (clone $checkout)->setBookingId(5)
                ->setCleaningType(HKCleanings::TYPE_OWNER)
                ->setBillTo(HKCleanings::BILL_TO_CLIENT)
                ->setO2CollectedFee('950.00')
                ->setCleaningCost('0.00')
                ->setLaundryCost('0.00'),
        ];

        // A completed cleaning keeps an explicitly frozen zero even if the reservation fee rises.
        $frozen = clone $cleanings[0];
        $frozen->rememberFrozenCharge('0.00', '275.00');
        $cleanings[] = $frozen;

        $connection = $this->createMock(Connection::class);
        $connection->method('fetchAllAssociative')->willReturn([]);
        $connection->method('fetchAllAssociativeIndexed')->willReturn([
            1 => ['cleaning_fee' => '1200.00', 'guest_type' => 'guest'],
            2 => ['cleaning_fee' => '0.00', 'guest_type' => 'guest'],
            3 => ['cleaning_fee' => null, 'guest_type' => 'guest'],
            5 => ['cleaning_fee' => '0.00', 'guest_type' => 'Owner'],
        ]);

        $query = $this->createMock(Query::class);
        $query->method('getResult')->willReturn($cleanings);
        $em = $this->createMock(EntityManagerInterface::class);
        $builder = $this->getMockBuilder(QueryBuilder::class)
            ->setConstructorArgs([$em])
            ->onlyMethods(['getQuery'])
            ->getMock();
        $builder->method('getQuery')->willReturn($query);
        $em->method('getConnection')->willReturn($connection);
        $em->method('createQueryBuilder')->willReturn($builder);

        $view = (new HKReconcileService($em))->getMonthView('2026-11', 'Playa del Carmen');

        self::assertSame(['Alor'], array_values(array_unique(array_column($view['rows'], 'unit_status'))));
        self::assertSame([1, 2, 3, 4, 1, null, 5, 1], array_column($view['rows'], 'booking_id'));
        self::assertSame(HKCleanings::BILL_TO_CLIENT, $view['rows'][6]['bill_to']);
        self::assertSame('275.00', $view['rows'][7]['expected_cost']);
        self::assertSame(['1200.00', '0.00', '900.00', '1050.00', '900.00', '900.00', '950.00', '0.00'], array_column($view['rows'], 'charged_cost'));
        self::assertSame([...array_fill(0, 6, '300.00'), '0.00', '300.00'], array_column($view['rows'], 'total_cost'));
        self::assertSame(['900.00', '-300.00', '600.00', '750.00', '600.00', '600.00', '950.00', '-300.00'], array_column($view['rows'], 'diff'));
        self::assertSame('5900.00', $view['totals']['charged']);
        self::assertSame('3800.00', $view['totals']['diff']);
    }
    public function testCancelledRowsRemainVisibleButNeverContributeToTotals(): void
    {
        $rows = [];
        foreach (['Tulum', 'Playa del Carmen'] as $city) {
            foreach ([HKCleanings::BILL_TO_CLIENT, HKCleanings::BILL_TO_GUEST, HKCleanings::BILL_TO_OWNERS2] as $billTo) {
                $unit = (new Unit())->setCity($city)->setUnitName('Synthetic');
                (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, 1);
                $rows[] = (new HKCleanings())->setUnit($unit)
                    ->setCity($city)->setStatus('cancelled')->setReportStatus('reported')
                    ->setBillTo($billTo)->setCleaningCost('300.00')->setLaundryCost('50.00')
                    ->setO2CollectedFee('900.00')->setCheckoutDate(new \DateTimeImmutable('2026-11-23'));
            }
        }
        $rows[] = (clone $rows[0])->setStatus('pending')->setReportStatus('pending');
        $db = $this->createMock(Connection::class);
        $db->method('fetchAllAssociative')->willReturn([]);
        $em = $this->createMock(EntityManagerInterface::class);
        $query = $this->createMock(Query::class);
        $query->method('getResult')->willReturn($rows);
        $builder = $this->getMockBuilder(QueryBuilder::class)->setConstructorArgs([$em])->onlyMethods(['getQuery'])->getMock();
        $builder->method('getQuery')->willReturn($query);
        $em->method('createQueryBuilder')->willReturn($builder);
        $em->method('getConnection')->willReturn($db);
        $view = (new HKReconcileService($em))->getMonthView('2026-11', ['Tulum', 'Playa del Carmen']);
        self::assertCount(7, $view['rows']);
        self::assertSame('0.00', $view['totals']['charged']);
        self::assertSame('0.00', $view['totals']['diff']);
        self::assertSame(array_fill(0, 7, '300.00'), array_column($view['rows'], 'cleaning_cost'));
        self::assertStringContainsString("IN ('done', 'cancelled')", $builder->getDQL());
        self::assertStringContainsString('snapshot.hkCleaning = hc', $builder->getDQL());
    }

}

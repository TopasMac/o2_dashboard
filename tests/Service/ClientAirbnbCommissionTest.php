<?php

namespace App\Tests\Service;

use App\Entity\{AllBookings, BookingConfig, Unit};
use App\Repository\BookingConfigRepository;
use App\Service\{BookingAggregatorService, BookingCalculatorService, BookingNightCalculator, MonthSliceRefresher, ReservationConfigService};
use App\Repository\IcalEventRepository;
use App\Service\ICal\BookingIcalReconcileService;
use Doctrine\DBAL\Connection;
use Doctrine\ORM\{EntityManagerInterface, EntityRepository};
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

final class ClientAirbnbCommissionTest extends TestCase
{
    public function testCutoffAndManualPayout(): void
    {
        $this->checkStay('2026-10-31', 18.5, 1665.00);
        $this->checkStay('2026-11-01', 15.488, 1393.92);
        $this->checkStay('2027-01-01', 15.488, 1393.92);
    }

    public function testReportedStayRetainsStoredRateEvenWithRoundedFormInput(): void
    {
        $this->checkStay('2026-11-01', 18.5, 1665.00, 18.5);
    }

    public function testClientPlaceholderUsesArrivalWhileOtherUnitsKeepToday(): void
    {
        $db = $this->createMock(Connection::class);
        $db->expects(self::exactly(2))->method('fetchAssociative')
            ->willReturnCallback(static function (string $sql, array $params): array {
                $client = $params['prefix'] === 'client_%';
                self::assertSame($client ? '2026-10-31' : date('Y-m-d'), $params['asOf']);
                return ['default_tax_percentage' => $client ? 0 : 12, 'default_commission_percentage' => $client ? 18.5 : 20];
            });
        $service = new BookingIcalReconcileService($this->createStub(EntityManagerInterface::class),
            $this->createStub(IcalEventRepository::class), $db);
        $lookup = new \ReflectionMethod($service, 'getPercentsForUnitPaymentType');
        $arrival = new \DateTimeImmutable('2026-10-31');
        self::assertSame([0.0, 18.5], $lookup->invoke($service, 'CLIENT', 0, 0, $arrival));
        self::assertSame([12.0, 20.0], $lookup->invoke($service, 'OWNERS2', 0, 0, $arrival));
    }

    private function checkStay(string $date, float $percent, float $amount, ?float $reported = null): void
    {
        $repo = $this->createMock(BookingConfigRepository::class);
        $repo->method('findOneBy')->willReturnCallback(static function (array $criteria) {
            $new = $criteria['configCode'] === 'client_1126';
            return (new BookingConfig())->setConfigCode($criteria['configCode'])
                ->setEffectiveDate(new \DateTime($new ? '2026-11-01' : '2025-01-01'))
                ->setDefaultTaxPercentage(0)->setDefaultCommissionPercentage($new ? 15.488 : 18.5);
        });
        $repo->method('reportedCommissionPercent')->willReturn($reported);
        $units = $this->createMock(EntityRepository::class);
        $units->method('find')->willReturn((new Unit())->setPaymentType('CLIENT'));
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('getRepository')->willReturn($units);
        $service = new BookingAggregatorService($em, $repo, new BookingCalculatorService(new BookingNightCalculator()),
            new ReservationConfigService($repo), $this->createStub(MonthSliceRefresher::class),
            new NullLogger(), new BookingNightCalculator());
        $booking = new AllBookings();
        (new \ReflectionProperty(AllBookings::class, 'id'))->setValue($booking, 42);
        $booking->setUnitId(1)->setSource('Airbnb')->setCheckIn(new \DateTime($date))
            ->setCheckOut(new \DateTime($date.' +5 days'))->setBookingDate(new \DateTime('2026-09-01'))
            ->setPayout(9800)->setCleaningFee(800)->setCommissionPercent(15.49);
        $service->recalculateAllBookingFields($booking);
        self::assertSame(9800.0, $booking->getPayout());
        self::assertSame(9000.0, $booking->getCommissionBase());
        self::assertSame(0.0, $booking->getTaxAmount());
        self::assertSame($percent, $booking->getCommissionPercent());
        self::assertSame($amount, $booking->getCommissionValue());
        self::assertSame($amount + 800, $booking->getO2Total());
    }
}

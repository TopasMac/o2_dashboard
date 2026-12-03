<?php
namespace App\Tests\Service;

use App\Entity\AllBookings;
use App\Entity\BookingConfig;
use App\Service\BookingCalculatorService;
use App\Service\BookingNightCalculator;
use App\Service\BookingStatusUpdaterService;
use App\Service\HKCleaningManager;
use App\Service\HoldExpiryPolicy;
use Doctrine\ORM\EntityManagerInterface;
use PHPUnit\Framework\TestCase;

final class HoldExpiryPolicyTest extends TestCase
{
    private function hold(): AllBookings
    {
        return (new AllBookings())->setSource('Owners2')->setGuestType('Hold')->setStatus('Active')
            ->setHoldExpiresAt(new \DateTimeImmutable('2026-12-03T10:00:00-05:00'))
            ->setPayout(1000)->setCleaningFee(200)->setTaxAmount(120)->setNetPayout(880)
            ->setCommissionBase(680)->setCommissionValue(136)->setClientIncome(544)->setO2Total(336)->setRoomFee(340);
    }

    public function testDueHoldExpiresAtExactInstantAndZerosAllFinancialAmounts(): void
    {
        $hold = $this->hold();
        $now = new \DateTimeImmutable('2026-12-03T15:00:00Z');
        self::assertTrue(HoldExpiryPolicy::expireIfDue($hold, $now));
        self::assertSame('Expired', $hold->getStatus());
        foreach (['Payout','CleaningFee','TaxAmount','NetPayout','CommissionBase','CommissionValue','ClientIncome','O2Total','RoomFee'] as $field) {
            self::assertEquals(0, $hold->{'get'.$field}());
        }
        self::assertNotNull($hold->getHoldExpiresAt());
        self::assertTrue(HoldExpiryPolicy::expireIfDue($hold, $now));
    }

    public function testUnexpiredConfirmedCancelledAndNonHoldReservationsRemainUntouched(): void
    {
        $now = new \DateTimeImmutable('2026-12-03T15:00:00Z');
        $holds = [
            $this->hold()->setHoldExpiresAt($now->modify('+1 second')),
            $this->hold()->setHoldExpiresAt(null),
            $this->hold()->setConfirmedAt($now->modify('-1 hour')),
            $this->hold()->setStatus('Cancelled'),
            $this->hold()->setGuestType('New')->setSource('Private')->setStatus('Upcoming'),
        ];
        foreach ($holds as $hold) {
            $status = $hold->getStatus();
            self::assertFalse(HoldExpiryPolicy::expireIfDue($hold, $now));
            self::assertSame($status, $hold->getStatus());
            self::assertEquals(1000, $hold->getPayout());
        }
    }

    public function testStatusRefreshExpiresHoldWithoutHousekeepingSideEffects(): void
    {
        $hold = $this->hold();
        $em = $this->createMock(EntityManagerInterface::class);
        $em->expects(self::once())->method('persist')->with($hold);
        $em->expects(self::once())->method('flush');
        $hk = $this->createMock(HKCleaningManager::class);
        $hk->expects(self::never())->method('syncCheckoutCleaningForBooking');
        (new BookingStatusUpdaterService($em, $hk))->updateStatuses([$hold], true, new \DateTimeImmutable('2026-12-04'));
        self::assertSame('Expired', $hold->getStatus());
        self::assertEquals(0, $hold->getPayout());
    }

    public function testCalculatorDoesNotRestoreMoneyOnAnExpiredHold(): void
    {
        $hold = $this->hold()->setStatus('Expired');
        (new BookingCalculatorService(new BookingNightCalculator()))->recalculate($hold, null, new BookingConfig());
        self::assertSame('Expired', $hold->getStatus());
        self::assertEquals(0, $hold->getCleaningFee());
        self::assertEquals(0, $hold->getCommissionValue());
    }
    public function testAggregatorDoesNotReactivateAnExpiredHoldOrRecalculateItsAmounts(): void
    {
        $hold = $this->hold()->setStatus('Expired');
        $aggregator = (new \ReflectionClass(\App\Service\BookingAggregatorService::class))->newInstanceWithoutConstructor();
        $aggregator->recalculateAllBookingFields($hold);
        self::assertSame('Expired', $hold->getStatus());
        self::assertEquals(0, $hold->getPayout());
        self::assertEquals(0, $hold->getCleaningFee());
    }

    public function testExpiredHoldCannotKeepOrRecreateMonthlyCommissionSlices(): void
    {
        $db = $this->createMock(\Doctrine\DBAL\Connection::class);
        $db->method('fetchAssociative')->willReturn(['source' => 'Private', 'guest_type' => 'Hold', 'status' => 'Expired']);
        $db->expects(self::once())->method('executeStatement')->with('DELETE FROM `booking_month_slice` WHERE `booking_id` = :bid', ['bid' => 123])->willReturn(1);
        $refresher = new \App\Service\MonthSliceRefresher($db, new \Psr\Log\NullLogger(), $this->createMock(\App\Service\HKCleaningRateResolver::class));
        self::assertSame(0, $refresher->refreshForBooking(123, new \DateTimeImmutable('2026-12-05'), new \DateTimeImmutable('2026-12-08')));
    }
}

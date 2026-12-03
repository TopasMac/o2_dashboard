<?php
namespace App\Tests\Command;

use App\Command\AutoCancelHoldsCommand;
use App\Entity\AllBookings;
use App\Service\BookingStatusUpdaterService;
use App\Service\MonthSliceRefresher;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\EntityRepository;
use Doctrine\ORM\Query;
use Doctrine\ORM\QueryBuilder;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Tester\CommandTester;

final class AutoCancelHoldsCommandTest extends TestCase
{
    public static function modes(): array { return [[false], [true]]; }

    #[DataProvider('modes')]
    public function testSweeperZeroesAmountsAndDryRunDoesNotMutate(bool $dryRun): void
    {
        $hold = (new AllBookings())->setGuestType('Hold')->setSource('Owners2')->setStatus('Active')
            ->setHoldExpiresAt(new \DateTimeImmutable('2000-01-01'))->setPayout(1000)->setCleaningFee(200)
            ->setCheckIn(new \DateTimeImmutable('2026-12-05'))->setCheckOut(new \DateTimeImmutable('2026-12-08'));
        (new \ReflectionProperty($hold, 'id'))->setValue($hold, 123);
        $em = $this->createMock(EntityManagerInterface::class);
        $query = $this->createMock(Query::class);
        $query->method('getResult')->willReturn([$hold]);
        $builder = $this->getMockBuilder(QueryBuilder::class)->setConstructorArgs([$em])->onlyMethods(['getQuery'])->getMock();
        $builder->method('getQuery')->willReturn($query);
        $repo = $this->createMock(EntityRepository::class);
        $repo->method('createQueryBuilder')->willReturn($builder);
        $em->method('getRepository')->willReturn($repo);
        $em->expects($dryRun ? self::never() : self::once())->method('persist');
        $em->expects($dryRun ? self::never() : self::once())->method('flush');
        $refresher = $this->createMock(MonthSliceRefresher::class);
        $refresher->expects($dryRun ? self::never() : self::once())->method('refreshForBooking');
        $updater = $this->createMock(BookingStatusUpdaterService::class);
        $updater->expects($dryRun ? self::never() : self::once())->method('updateStatuses');
        $tester = new CommandTester(new AutoCancelHoldsCommand($em, $refresher, $updater));
        self::assertSame(0, $tester->execute(['--month' => '2026-12'] + ($dryRun ? ['--dry-run' => true] : [])));
        self::assertStringContainsString('b.checkIn < :monthEnd AND b.checkOut > :monthStart', $builder->getDQL());
        self::assertSame('2026-12-01', $builder->getParameter('monthStart')->getValue()->format('Y-m-d'));
        self::assertSame('2027-01-01', $builder->getParameter('monthEnd')->getValue()->format('Y-m-d'));
        self::assertSame($dryRun ? 'Active' : 'Expired', $hold->getStatus());
        self::assertEquals($dryRun ? 1000 : 0, $hold->getPayout());
        self::assertEquals($dryRun ? 200 : 0, $hold->getCleaningFee());
    }
}

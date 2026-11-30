<?php

namespace App\Tests\Service;

use App\Entity\Unit;
use App\Service\DashboardAlertsService;
use App\Service\ServicesPaymentStatusService;
use App\Service\AlertStateStore;
use App\Entity\User;
use Doctrine\DBAL\DriverManager;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\EntityRepository;
use PHPUnit\Framework\TestCase;

final class DashboardAlertsServiceTest extends TestCase
{
    public function testUpcomingInternetAlertIncludesMobilePaymentDetails(): void
    {
        $today = new \DateTimeImmutable('today');
        $todayDay = (int) $today->format('j');
        $deadline = min($todayDay + 7, (int) $today->format('t'));
        $currentYearMonth = $today->format('Y-m');

        $unit = $this->createMock(Unit::class);
        $unit->method('getId')->willReturn(42);
        $unit->method('getUnitName')->willReturn('Casa Prueba');
        $unit->method('getCity')->willReturn('Playa del Carmen');
        $unit->method('getStatus')->willReturn('Active');
        $unit->method('getInternetReference')->willReturn('REF-123');
        $unit->method('getInternetPago')->willReturn('123456789012');
        $unit->method('getInternetIsp')->willReturn('Proveedor');
        $unit->method('getInternetCost')->willReturn(899.50);

        $repository = $this->createMock(EntityRepository::class);
        $repository->method('findAll')->willReturn([$unit]);

        $entityManager = $this->createMock(EntityManagerInterface::class);
        $entityManager->method('getRepository')
            ->with(Unit::class)
            ->willReturn($repository);

        $paid = false;
        $paymentStatus = $this->createMock(ServicesPaymentStatusService::class);
        $paymentStatus->method('getStatusForUnitYearMonth')
            ->willReturnCallback(static function (Unit $statusUnit, string $yearMonth) use ($unit, $currentYearMonth, $deadline, &$paid): array {
                self::assertSame($unit, $statusUnit);

                if ($yearMonth !== $currentYearMonth) {
                    return [
                        'expected' => [],
                        'missing' => [],
                        'valueWarnings' => [],
                        'paidTotalsThisMonth' => [],
                        'paidTransactionIdsThisMonth' => [],
                    ];
                }

                return [
                    'expected' => [
                        'Internet' => true,
                        'internetDeadline' => $deadline,
                        'internetOverdueThisMonth' => false,
                    ],
                    'missing' => $paid ? [] : ['Internet'],
                    'valueWarnings' => [],
                    'paidTotalsThisMonth' => [],
                    'paidTransactionIdsThisMonth' => [],
                ];
            });

        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $db->executeStatement('CREATE TABLE alert_user_state (user_id INT, occurrence_key VARCHAR(191), read_at DATETIME, dismissed_at DATETIME, PRIMARY KEY(user_id, occurrence_key))');
        $states = new AlertStateStore($db);
        $service = new DashboardAlertsService($entityManager, $paymentStatus, $states);
        $method = (new \ReflectionClass($service))->getMethod('buildServicePaymentAlerts');
        $method->setAccessible(true);

        $alerts = $method->invoke($service);

        self::assertCount(1, $alerts);
        self::assertSame('service-payment-due-soon', $alerts[0]['type']);
        self::assertSame($deadline, $alerts[0]['deadline']);
        self::assertSame('REF-123', $alerts[0]['serviceReference']);
        self::assertSame('123456789012', $alerts[0]['paymentReference']);
        self::assertSame('Proveedor', $alerts[0]['serviceProvider']);
        self::assertSame(899.50, $alerts[0]['amount']);
        $actor = new User();
        (new \ReflectionProperty(User::class, 'id'))->setValue($actor, 1);
        $other = new User();
        (new \ReflectionProperty(User::class, 'id'))->setValue($other, 2);
        $key = $alerts[0]['occurrenceKey'];
        $states->mark(1, [$key], 'read');
        self::assertCount(1, $method->invoke($service, $actor), 'Reading does not resolve or dismiss.');
        $states->mark(1, [$key], 'dismiss');
        self::assertSame([], $method->invoke($service, $actor), 'Every API consumer respects this user dismissal.');
        self::assertCount(1, $method->invoke($service, $other), 'Other users still see the unpaid bill.');
        $paid = true;
        self::assertSame([], $method->invoke($service, $other), 'Recording payment resolves the condition for everyone.');
    }
}

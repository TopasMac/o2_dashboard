<?php

namespace App\Tests\Controller;

use App\Controller\Api\ServiceJobsController;
use App\Entity\{HKTransactions, ServiceJob, TransactionCategory, Unit};
use Doctrine\ORM\{EntityManagerInterface, EntityRepository};
use Doctrine\DBAL\LockMode;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\Container;
use Symfony\Component\HttpFoundation\Request;

final class ServiceJobAllocationBillingTest extends TestCase
{
    public static function targets(): iterable
    {
        foreach (['Playa del Carmen' => 'Playa', 'Tulum' => 'Tulum'] as $city => $suffix) {
            foreach (['Client', 'Owners2', 'Guest', 'Housekeepers'] as $target) {
                yield $city.' '.$target => [$city, $target, 'HK_'.$suffix];
            }
        }
    }

    #[DataProvider('targets')]
    public function testAllocationOverridesJobDefaultAndDerivesCostCentreIncludingZeroAmounts(string $city, string $target, string $costCentre): void
    {
        $this->allocate($city, $target, $costCentre, false);
    }

    #[DataProvider('targets')]
    public function testEditingAllocationRecomputesTargetAndCostCentre(string $city, string $target, string $costCentre): void
    {
        $this->allocate($city, $target, $costCentre, true);
    }

    private function allocate(string $city, string $target, string $costCentre, bool $editing): void
    {
        $unit = (new Unit())->setUnitName('Synthetic unit')->setCity($city);
        $category = (new TransactionCategory())->setName('Mantenimiento')->setType('Gasto');
        $job = new ServiceJob($unit, $category, new \DateTimeImmutable('2026-12-04'), 'Synthetic service');
        $job->setStatus('done');
        $em = $this->createMock(EntityManagerInterface::class);
        $repo = $this->createMock(EntityRepository::class);
        $tx = $editing ? (new HKTransactions())->setCostCentre('old centre')->setAllocationTarget('Client') : null;
        if ($tx) (new \ReflectionProperty(HKTransactions::class, 'id'))->setValue($tx, 9);
        $repo->method('findOneBy')->willReturn($tx);
        $em->method('getRepository')->with(HKTransactions::class)->willReturn($repo);
        $em->method('find')->willReturnCallback(static function ($class, $id, $lock = null) use ($category, $job) {
            if ($class === TransactionCategory::class && $id === 2) return $category;
            self::assertSame(ServiceJob::class, $class); self::assertSame(12, $id); self::assertSame(LockMode::PESSIMISTIC_WRITE, $lock);
            return $job;
        });
        $saved = $tx;
        $em->method('persist')->willReturnCallback(static function ($value) use (&$saved) { $saved = $value; });
        $em->method('wrapInTransaction')->willReturnCallback(static fn ($callback) => $callback());
        $controller = new ServiceJobsController($em); $controller->setContainer(new Container());
        $payload = ['requestKey' => '00000000-0000-4000-8000-000000000001', 'date' => '2026-12-04', 'categoryId' => 2,
            'allocationTarget' => $target, 'description' => 'Synthetic work', 'paid' => 0, 'charged' => 0, 'costCentre' => 'spoofed',
        ];
        if ($editing) $payload['allocationId'] = 9;
        $response = $controller->saveAllocation(12, Request::create('/', 'PUT', content: json_encode($payload)));
        self::assertSame(200, $response->getStatusCode(), $response->getContent());
        self::assertInstanceOf(HKTransactions::class, $saved);
        self::assertSame($target, $saved->getAllocationTarget()); self::assertSame($costCentre, $saved->getCostCentre());
        self::assertSame($unit, $saved->getUnit()); self::assertSame($city, $saved->getCity());
        self::assertSame('0', $saved->getPaid()); self::assertSame('0', $saved->getCharged());
        self::assertSame('CLIENT', $job->getBillTo(), 'An allocation override does not rewrite the job default.');
    }

    public function testOwners2ExpenseTracksChargedIncludingWhenHkHasNoMargin(): void
    {
        $category = (new TransactionCategory())->setName('Equipment');
        $external = (new TransactionCategory())->setName('Servicios Externos');
        $line = (new HKTransactions())->setAllocationTarget('Owners2')->setDate(new \DateTimeImmutable('2026-12-10'))
            ->setCategory($category)->setDescription('Repair')->setNotes('Invoice')->setPaid('50')->setCharged('50');
        $line->syncOwners2Expense('Owners2_Tulum', $external);
        $expense = $line->owners2Expense();
        self::assertSame('Gasto', $expense->getType());
        self::assertSame('Owners2_Tulum', $expense->getCostCentre());
        self::assertSame('50', $expense->getAmount());
        self::assertSame($external, $expense->getCategory());
        self::assertSame('Invoice', $expense->getComments());
        $line->setCharged('75.25')->setDescription('Revised')->syncOwners2Expense('Owners2_Tulum', $external);
        self::assertSame($expense, $line->owners2Expense());
        self::assertSame('75.25', $expense->getAmount());
        self::assertSame('Equipment · Revised', $expense->getDescription());
        $line->setDescription('  ')->syncOwners2Expense('Owners2_Tulum', $external);
        self::assertSame('Equipment', $expense->getDescription());
        $line->setAllocationTarget('Guest')->syncOwners2Expense('Owners2_Tulum', $external);
        self::assertNull($line->owners2Expense());
        $line->setAllocationTarget('Owners2')->setCharged('0.00')->syncOwners2Expense('Owners2_Tulum', $external);
        self::assertNull($line->owners2Expense());
    }

    public function testJobSupportsAllFourBillingDefaults(): void
    {
        $job = new ServiceJob(new Unit(), new TransactionCategory(), new \DateTimeImmutable(), 'Synthetic');
        foreach (['CLIENT', 'OWNERS2', 'GUEST', 'HOUSEKEEPERS'] as $billTo) {
            $job->setBillTo($billTo); self::assertSame($billTo, $job->getBillTo());
        }
        $this->expectException(\InvalidArgumentException::class); $job->setBillTo('OTHER');
    }
}

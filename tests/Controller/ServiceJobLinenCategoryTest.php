<?php
namespace App\Tests\Controller;

use App\Controller\Api\ServiceJobsController;
use App\Entity\ServiceJob;
use App\Entity\TransactionCategory;
use App\Entity\Unit;
use Doctrine\ORM\EntityManagerInterface;
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\Container;
use Symfony\Component\HttpFoundation\Request;

final class ServiceJobLinenCategoryTest extends TestCase
{
    public function testLinenCategoryCanBeScheduledAndPassesAllocationValidation(): void
    {
        $unit = (new Unit())->setStatus('Active')->setUnitName('Synthetic unit')->setCity('Playa del Carmen');
        (new \ReflectionProperty($unit, 'id'))->setValue($unit, 1);
        $category = (new TransactionCategory())->setName('Blancos_extra')->setType('Gasto');
        (new \ReflectionProperty($category, 'id'))->setValue($category, 13);
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('find')->willReturnCallback(fn ($class, $id) => match ($class) {
            Unit::class => $unit,
            TransactionCategory::class => $category,
            default => null,
        });
        $em->method('wrapInTransaction')->willReturnCallback(fn ($callback) => $callback());
        $controller = new ServiceJobsController($em);
        $controller->setContainer(new Container());
        $request = fn ($data) => new Request(content: json_encode($data));
        $created = $controller->create($request(['unitId' => 1, 'categoryId' => 13, 'scheduledDate' => '2026-12-04', 'description' => 'Extra linens']));
        self::assertSame(201, $created->getStatusCode());
        self::assertSame(13, json_decode($created->getContent(), true)['job']['category']['id']);
        $allocation = $controller->saveAllocation(999, $request([
            'date' => '2026-12-04', 'categoryId' => 13, 'allocationTarget' => 'Client',
            'paid' => '50.00', 'charged' => '100.00', 'description' => 'Extra linens',
            'requestKey' => '00000000-0000-4000-8000-000000000001',
        ]));
        // Reaching the job lookup proves Blancos_extra passes the allocation category policy.
        self::assertSame(404, $allocation->getStatusCode());
        self::assertSame('Service job not found.', json_decode($allocation->getContent(), true)['error']);
    }
}

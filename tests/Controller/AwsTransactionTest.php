<?php

declare(strict_types=1);

namespace App\Tests\Controller;

use App\Controller\Api\O2TransactionsController;
use App\Entity\{O2Transactions, TransactionCategory, UnitDocument};
use Doctrine\ORM\{EntityManagerInterface, EntityRepository};
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Serializer\SerializerInterface;

final class AwsTransactionTest extends TestCase
{
    public function testStatementIsSavedWithTheExpenseUsingTheOriginalMonth(): void
    {
        $category = $this->createStub(TransactionCategory::class);
        $category->method('isAllowO2')->willReturn(true);
        $category->method('getType')->willReturn('Gasto');
        $repo = $this->createStub(EntityRepository::class);
        $repo->method('find')->willReturn($category);
        $saved = [];
        $repo->method('findOneBy')->willReturnCallback(static function ($criteria) use (&$saved) {
            return isset($criteria['o2Transaction']) ? ($saved[1] ?? null) : null;
        });
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('getRepository')->willReturn($repo);
        $em->method('persist')->willReturnCallback(static function ($entity) use (&$saved) {
            $saved[] = $entity;
        });
        $em->expects(self::once())->method('flush');
        $data = ['date'=>'2027-01-02','category'=>20,'type'=>'Gasto','amount'=>'12.00',
            'costCentre'=>'Owners2','description'=>'AWS'];
        $create = fn ($month) => (new O2TransactionsController())->create(
            Request::create('/', 'POST', content: json_encode($data + ['awsBillingMonth'=>$month])),
            $em, $this->createStub(SerializerInterface::class)
        );
        self::assertSame(400,$create('2026-12&redirect=bad')->getStatusCode());
        self::assertSame([], $saved);
        $response = $create('2026-12');
        self::assertSame(201,$response->getStatusCode());
        self::assertInstanceOf(O2Transactions::class,$saved[0]);
        self::assertInstanceOf(UnitDocument::class,$saved[1]);
        self::assertSame($saved[0],$saved[1]->getO2Transaction());
        self::assertSame('https://console.aws.amazon.com/billing/home#/bills?year=2026&month=12',$saved[1]->getPublicUrl());
        self::assertSame($saved[1]->getPublicUrl(),json_decode($response->getContent(),true)['documentUrl']);
    }
}

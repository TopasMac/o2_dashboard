<?php
namespace App\Tests\Controller;

use App\Controller\Api\HKTransactionsController;
use Doctrine\DBAL\DriverManager;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\EntityRepository;
use Doctrine\ORM\Query;
use Doctrine\ORM\QueryBuilder;
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\Container;

final class HKTransactionUnitOptionsTest extends TestCase
{
    public function testOptionsIncludeHousekeepersActiveAndOnlyHistoricallyUsedInactiveUnits(): void
    {
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $db->executeStatement('CREATE TABLE unit (id INTEGER PRIMARY KEY, unit_name TEXT, city TEXT, status TEXT)');
        $db->executeStatement('CREATE TABLE hktransactions (unit_id INTEGER)');
        $db->executeStatement("INSERT INTO unit VALUES
            (1,'Active unused','Tulum','Active'),(2,'Inactive used','Tulum','Inactive'),
            (3,'Inactive unused','Tulum','Inactive'),(4,'Alor used','Tulum','Alor'),
            (5,'Unknown used','Tulum',NULL),(6,'Other used','Tulum','Prospect'),
            (7,'Active used','Tulum',' active '),
            (8,'Housekeepers',NULL,'Internal'),(9,'Other internal',NULL,'Internal')");
        $db->executeStatement('INSERT INTO hktransactions VALUES (2),(2),(4),(5),(6),(7),(NULL)');
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('getConnection')->willReturn($db);
        $query = $this->createMock(Query::class);
        $query->method('getArrayResult')->willReturn([['id' => 8, 'name' => 'Limpieza_extra', 'type' => 'Gasto', 'allowHk' => true]]);
        $builder = $this->getMockBuilder(QueryBuilder::class)->setConstructorArgs([$em])->onlyMethods(['getQuery'])->getMock();
        $builder->method('getQuery')->willReturn($query);
        $repository = $this->createMock(EntityRepository::class);
        $repository->method('createQueryBuilder')->willReturn($builder);
        $em->method('getRepository')->willReturn($repository);
        $controller = new HKTransactionsController();
        $controller->setContainer(new Container());
        $response = $controller->formOptions($em);
        self::assertSame(200, $response->getStatusCode());
        $data = json_decode($response->getContent(), true);
        self::assertSame([1,7,8,2], array_column($data['units'], 'id'));
        self::assertSame(['Active unused','Active used','Housekeepers','Inactive used'], array_column($data['units'], 'unitName'));
        self::assertSame(8, $data['categories'][0]['id']);
        self::assertContains('Tulum', $data['cities']);
    }
}

<?php

namespace App\Tests\Controller;

use App\Controller\Api\ServiceProviderReadController;
use App\Entity\Employee;
use App\Entity\ServiceProvider;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\Query;
use Doctrine\ORM\QueryBuilder;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;

final class ServiceProviderDirectoryQueryTest extends TestCase
{
    public function testDirectoryBuildsEmployeeJoinWithARealQueryBuilder(): void
    {
        $employee = new Employee();
        (new \ReflectionProperty(Employee::class, 'id'))->setValue($employee, 8);
        $linked = (new ServiceProvider())->setName('Synthetic linked provider')->setEmployee($employee);
        $external = (new ServiceProvider())->setName('Synthetic external provider');
        $em = $this->createMock(EntityManagerInterface::class);
        $query = $this->getMockBuilder(Query::class)->disableOriginalConstructor()->onlyMethods(['getResult'])->getMock();
        $query->expects(self::once())->method('getResult')->willReturn([$linked, $external]);
        $em->method('createQueryBuilder')->willReturn(new QueryBuilder($em));
        $em->expects(self::once())->method('createQuery')->with(self::callback(static function (string $dql): bool {
            return str_contains($dql, 'FROM App\\Entity\\ServiceProvider sp LEFT JOIN sp.employee employee')
                && str_contains($dql, 'sp.isActive = :active');
        }))->willReturn($query);

        $controller = new ServiceProviderReadController($em);
        $controller->setContainer(new \Symfony\Component\DependencyInjection\Container());
        $response = $controller->list(Request::create('/api/service-providers'));
        self::assertSame(200, $response->getStatusCode());
        $data = json_decode($response->getContent(), true, flags: JSON_THROW_ON_ERROR);
        self::assertTrue($data['ok']);
        self::assertSame(8, $data['providers'][0]['employee_id']);
        self::assertNull($data['providers'][1]['employee_id']);
    }
}

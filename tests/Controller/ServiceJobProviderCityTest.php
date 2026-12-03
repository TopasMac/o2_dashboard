<?php
namespace App\Tests\Controller;

use App\Controller\Api\ServiceJobsController;
use App\Entity\{ServiceJob, ServiceProvider, TransactionCategory, Unit};
use Doctrine\ORM\EntityManagerInterface;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\Container;
use Symfony\Component\HttpFoundation\Request;

final class ServiceJobProviderCityTest extends TestCase
{
    public static function cities(): iterable
    {
        foreach (['Playa del Carmen','Tulum'] as $city) {
            foreach (['Playa','Tulum','Both'] as $area) yield [$city,$area,$area==='Both'||($city==='Tulum'?$area==='Tulum':$area==='Playa')];
        }
    }

    #[DataProvider('cities')]
    public function testNewAssignmentsMustMatchCity(string $city,string $area,bool $allowed): void
    {
        [$unit,$category,$provider]=$this->fixtures($city,$area);
        $em=$this->createMock(EntityManagerInterface::class);
        $em->method('find')->willReturnCallback(static fn($class)=>match($class){Unit::class=>$unit,TransactionCategory::class=>$category,ServiceProvider::class=>$provider});
        $em->expects($allowed?self::once():self::never())->method('persist');
        $em->expects($allowed?self::once():self::never())->method('flush');
        $controller=new ServiceJobsController($em);$controller->setContainer(new Container());
        $response=$controller->create(Request::create('/','POST',content:json_encode(['unitId'=>1,'categoryId'=>2,'providerId'=>3,'scheduledDate'=>'2026-12-04','description'=>'Synthetic city test'])));
        self::assertSame($allowed?201:400,$response->getStatusCode(),$response->getContent());
        self::assertSame($allowed,$provider->servesCity($city));
    }

    public function testLegacyAssignmentIsNotBrokenByAnUnrelatedEdit(): void
    {
        [$unit,$category,$provider]=$this->fixtures('Tulum','Playa');
        $job=new ServiceJob($unit,$category,new \DateTimeImmutable('2026-12-04'),'Existing legacy assignment',$provider);
        $em=$this->createMock(EntityManagerInterface::class);
        $em->method('find')->willReturnCallback(static fn($class)=>match($class){ServiceJob::class=>$job,Unit::class=>$unit,TransactionCategory::class=>$category,ServiceProvider::class=>$provider});
        $em->method('wrapInTransaction')->willReturnCallback(static fn($callback)=>$callback());
        $controller=new ServiceJobsController($em);$controller->setContainer(new Container());
        $response=$controller->update(44,Request::create('/','PATCH',content:'{"notes":"Keep this historical assignment"}'));
        self::assertSame(200,$response->getStatusCode());self::assertSame($provider,$job->getProvider());
    }

    private function fixtures(string $city,string $area): array
    {
        $unit=(new Unit())->setUnitName('Synthetic unit')->setCity($city)->setStatus('Active');
        $category=(new TransactionCategory())->setName('Mantenimiento');
        $provider=(new ServiceProvider())->setName('Synthetic provider')->setArea($area);
        foreach([[$unit,1],[$category,2],[$provider,3]] as [$entity,$id]) (new \ReflectionProperty($entity,'id'))->setValue($entity,$id);
        return [$unit,$category,$provider];
    }
}

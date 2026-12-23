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

    public static function shuttleAssignments(): iterable
    {
        yield 'optional' => [null, 'Both', true, 201];
        yield 'city' => ['Shuttle', 'Tulum', true, 201];
        yield 'both cities' => ['Shuttle', 'Both', true, 201];
        yield 'wrong city' => ['Shuttle', 'Playa', true, 400];
        yield 'wrong occupation' => ['Handyman', 'Both', true, 400];
        yield 'inactive' => ['Shuttle', 'Both', false, 400];
    }

    #[DataProvider('shuttleAssignments')]
    public function testCreateShuttle(?string $occupation, string $area, bool $active, int $expected): void
    {
        [$unit, $category, $provider] = $this->fixtures('Tulum', $area);
        $condo = (new \App\Entity\Condo())->setGoogleMaps('https://example.org/map');
        $unit->setCondoId(7);
        (new \ReflectionProperty($unit, 'condo'))->setValue($unit, $condo);
        $category->setName('Shuttle');
        (new \ReflectionProperty($category, 'id'))->setValue($category, 23);
        $provider->setOccupation($occupation ?? '')->setIsActive($active);
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('find')->willReturnMap([
            [Unit::class, 1, null, null, $unit],
            [TransactionCategory::class, 23, null, null, $category],
            [ServiceProvider::class, 3, null, null, $provider],
        ]);
        $em->expects($expected === 201 ? self::once() : self::never())->method('flush');
        $controller = new ServiceJobsController($em);
        $controller->setContainer(new Container());
        $response = $controller->create(new Request(content: json_encode([
            'unitId' => 1, 'categoryId' => 23, 'providerId' => $occupation === null ? null : 3,
            'scheduledDate' => '2026-12-04', 'description' => 'Synthetic shuttle trip',
        ])));
        self::assertSame($expected, $response->getStatusCode(), $response->getContent());
        if ($expected === 201) {
            self::assertSame('https://example.org/map', json_decode($response->getContent(), true)['job']['unit']['googleMaps']);
        }
    }

    public function testAgendaOnlyIncludesTheCondoMapForShuttles(): void
    {
        [$unit, $category] = $this->fixtures('Tulum', 'Both');
        $unit->setCondoId(7);
        $condo = (new \App\Entity\Condo())->setGoogleMaps('https://example.org/map');
        (new \ReflectionProperty($unit, 'condo'))->setValue($unit, $condo);
        $job = new ServiceJob($unit, $category, new \DateTimeImmutable('2027-01-12'), 'Synthetic', null);
        $row = new \ReflectionMethod(ServiceJobsController::class, 'activityRow');
        self::assertNull($row->invoke(null, $job)['googleMaps']);
        (new \ReflectionProperty($category, 'id'))->setValue($category, 23);
        self::assertSame('https://example.org/map', $row->invoke(null, $job)['googleMaps']);
    }

    public static function shuttleEdits(): iterable
    {
        yield 'switch category with wrong occupation' => [false, 'Handyman', ['categoryId' => 23], 400];
        yield 'switch category with compatible driver' => [false, 'Shuttle', ['categoryId' => 23], 200];
        yield 'change unit outside coverage' => [true, 'Shuttle', ['unitId' => 4], 400];
        yield 'assign wrong occupation' => [true, 'Shuttle', ['providerId' => 5], 400];
        yield 'unrelated edit to historical job' => [true, 'Handyman', ['notes' => 'Synthetic update'], 200];
        yield 'remove historical assignment' => [true, 'Handyman', ['providerId' => null], 200];
    }

    #[DataProvider('shuttleEdits')]
    public function testUpdateShuttle(bool $startsAsShuttle, string $occupation, array $patch, int $expected): void
    {
        [$unit, $maintenance, $provider] = $this->fixtures('Tulum', 'Tulum');
        $provider->setOccupation($occupation);
        $otherUnit = (new Unit())->setUnitName('Synthetic Playa unit')->setCity('Playa del Carmen')->setStatus('Active');
        $otherProvider = (new ServiceProvider())->setName('Synthetic handyman')->setArea('Both')->setOccupation('Handyman');
        $shuttle = (new TransactionCategory())->setName('Shuttle');
        foreach ([[$otherUnit, 4], [$otherProvider, 5], [$shuttle, 23]] as [$entity, $id]) {
            (new \ReflectionProperty($entity, 'id'))->setValue($entity, $id);
        }
        $job = new ServiceJob($unit, $startsAsShuttle ? $shuttle : $maintenance, new \DateTimeImmutable('2026-12-04'), 'Synthetic job', $provider);
        $entities = [
            ServiceJob::class => [44 => $job], Unit::class => [1 => $unit, 4 => $otherUnit],
            TransactionCategory::class => [2 => $maintenance, 23 => $shuttle],
            ServiceProvider::class => [3 => $provider, 5 => $otherProvider],
        ];
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('find')->willReturnCallback(static fn ($class, $id) => $entities[$class][$id] ?? null);
        $em->method('wrapInTransaction')->willReturnCallback(static fn ($callback) => $callback());
        $em->expects($expected === 200 ? self::once() : self::never())->method('flush');
        $controller = new ServiceJobsController($em);
        $controller->setContainer(new Container());
        $response = $controller->update(44, new Request(content: json_encode($patch)));
        self::assertSame($expected, $response->getStatusCode(), $response->getContent());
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

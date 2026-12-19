<?php

namespace App\Tests\Controller;

use App\Controller\Api\UnitsController;
use App\Entity\Unit;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\EntityRepository;
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\Container;
use Symfony\Component\HttpFoundation\Request;

final class UnitMaintenanceRetirementTest extends TestCase
{
    public function testCreateActivePlayaUnitPersistsOnlyTheUnit(): void
    {
        $em = $this->createMock(EntityManagerInterface::class);
        $em->expects(self::never())->method('getRepository');
        $em->expects(self::once())->method('persist')->willReturnCallback(static function (Unit $unit): void {
            self::assertSame('Active', $unit->getStatus());
            self::assertSame('Playa del Carmen', $unit->getCity());
            self::assertSame('9007199254740993123', $unit->getAirbnbId());
            self::assertNotNull($unit->getAirbnbIcal());
            (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, 42);
        });
        $em->expects(self::once())->method('flush');

        $response = $this->controller()->createUnit($this->request('POST'), $em);
        self::assertSame(201, $response->getStatusCode());
        self::assertJsonStringEqualsJsonString('{"id":42}', $response->getContent());
    }

    public function testActivatingPlayaUnitDoesNotPersistSchedules(): void
    {
        $unit = (new Unit())->setAirbnbIcal('https://airbnb.com/calendar/ical/123.ics')->setStatus('Onboarding')->setCity('Playa del Carmen');
        (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, 42);
        $repo = $this->createMock(EntityRepository::class);
        $repo->expects(self::once())->method('find')->with(42)->willReturn($unit);
        $em = $this->createMock(EntityManagerInterface::class);
        $em->expects(self::once())->method('getRepository')->with(Unit::class)->willReturn($repo);
        $em->expects(self::never())->method('persist');
        $em->expects(self::once())->method('flush');

        $response = $this->controller()->updateUnit(42, $this->request('PATCH'), $em);
        self::assertSame('9007199254740993123', $unit->getAirbnbId());
        self::assertSame(200, $response->getStatusCode());
        self::assertSame('Active', $unit->getStatus());
        self::assertJsonStringEqualsJsonString('{"id":42}', $response->getContent());
    }

    public function testUrlTakesPriorityAndRemovalClearsDerivedId(): void
    {
        $unit = (new Unit())->setAirbnbIcal('https://www.airbnb.co.uk/calendar/ical/456.ics?s=test');
        $unit->setAirbnbId('123');
        self::assertSame('456', $unit->getAirbnbId());
        $unit->setAirbnbIcal(null);
        self::assertNull($unit->getAirbnbId());
        $unit->setAirbnbId('789');
        $unit->setAirbnbIcal('https://airbnb.com.example.org/calendar/ical/123.ics');
        self::assertSame('789', $unit->getAirbnbId());
        $unit->setAirbnbIcal('https://airbnb.com/calendar/ical/123abc.ics');
        self::assertSame('789', $unit->getAirbnbId());
    }

    private function controller(): UnitsController
    {
        $controller = new UnitsController();
        $controller->setContainer(new Container());

        return $controller;
    }

    private function request(string $method): Request
    {
        return Request::create('/api/units', $method, content: json_encode([
            'airbnb_ical' => 'https://www.airbnb.com/calendar/ical/9007199254740993123.ics?s=test',
            'airbnb_id' => '123',
            'unit_name' => 'Synthetic unit',
            'city' => 'Playa del Carmen',
            'status' => 'Active',
        ], JSON_THROW_ON_ERROR));
    }
}

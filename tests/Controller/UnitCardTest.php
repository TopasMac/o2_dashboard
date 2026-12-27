<?php

namespace App\Tests\Controller;

use App\Controller\Api\UnitsController;
use App\Entity\Unit;
use App\Entity\Condo;
use App\Service\UnitDetailsService;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\EntityRepository;
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\Container;
use Symfony\Component\HttpFoundation\Request;

final class UnitCardTest extends TestCase
{
    public function testScopedReadAndWriteKeepUnrelatedFields(): void
    {
        $controller = new UnitsController();
        $controller->setContainer(new Container());
        $unit = (new Unit())->setStatus('Active')->setPrivateIcalEnabled(false)->setInternetReference('0012');
        (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, 42);
        $repo = $this->createMock(EntityRepository::class);
        $repo->method('find')->with(42)->willReturn($unit);
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('getRepository')->with(Unit::class)->willReturn($repo);
        $em->expects(self::exactly(6))->method('flush');
        $em->method('find')->with(Condo::class, 7)->willReturn((new Condo())->setCity('Tulum'));
        $details = $this->createMock(UnitDetailsService::class);
        $details->method('getDetails')->willReturn([
            'unit_name'=>'Suite', 'id'=>42, 'access_code'=>'1234', 'airbnb_pass'=>'secret', 'wifi_password'=>'private',
        ]);
        $response = $controller->unitCard(42, 'identity', Request::create('/'), $details, $em);
        self::assertSame(['unit_name'=>'Suite', 'id'=>42], json_decode($response->getContent(), true));
        self::assertTrue($response->headers->hasCacheControlDirective('no-store'));
        $patch = fn($card, $values) => $controller->unitCard(42, $card,
            Request::create('/', 'PATCH', content: json_encode($values)), $details, $em)->getStatusCode();
        self::assertSame(400, $patch('access', ['door_code'=>'invalid']));
        self::assertSame(400, $patch('management', ['date_ended'=>'2026-01-01']));
        self::assertSame(200, $patch('identity', ['unit_floor'=>'3']));
        self::assertSame(200, $patch('management', ['cleaning_fee'=>123.50]));
        self::assertSame(200, $patch('access', ['access_code'=>'0007']));
        self::assertSame(200, $patch('services', ['internet'=>false, 'internet_pago'=>'00089', 'hoa_amount'=>1250]));
        self::assertSame(400, $patch('identity', ['city'=>'Override']));
        self::assertSame(200, $patch('identity', ['condo_id'=>7]));
        self::assertSame('Tulum', $unit->getCity());
        self::assertSame(200, $patch('identity', ['condo_id'=>null]));
        self::assertSame('Tulum', $unit->getCity());
        self::assertSame('3', $unit->getUnitFloor());
        self::assertEquals(123.50, $unit->getCleaningFee());
        self::assertSame('0007', $unit->getAccessCode());
        self::assertFalse($unit->getInternet());
        self::assertSame('00089', $unit->getInternetPago());
        self::assertEquals(1250, $unit->getHoaAmount());
        self::assertSame('0012', $unit->getInternetReference());
        self::assertFalse($unit->isPrivateIcalEnabled());
    }
}

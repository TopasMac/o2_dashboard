<?php

namespace App\Tests\Controller;

use App\Controller\Api\UnitsController;
use App\Entity\{Client, Condo, Unit};
use App\Service\UnitDetailsService;
use App\Service\PropertyPhotos\{LayoutProjection, RoomPlan};
use App\Service\Storage\PrivateFiles;
use Doctrine\DBAL\{Connection, DriverManager};
use Doctrine\ORM\{EntityManager, ORMSetup};
use Doctrine\ORM\Tools\SchemaTool;
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\Container;
use Symfony\Component\HttpFoundation\Request;

final class UnitLifecycleTest extends TestCase
{
    public function testManagementChangesSurviveReload(): void
    {
        self::exercise(DriverManager::getConnection(['driver'=>'pdo_sqlite', 'memory'=>true]));
    }

    public static function exercise(Connection $connection): void
    {
        $config = ORMSetup::createAttributeMetadataConfiguration([__DIR__.'/../../src/Entity'], true);
        $config->setNamingStrategy(new \Doctrine\ORM\Mapping\UnderscoreNamingStrategy());
        $em = new EntityManager($connection, $config);
        (new SchemaTool($em))->createSchema(array_map($em->getClassMetadata(...), [Client::class, Condo::class, Unit::class]));
        $controller = new class extends UnitsController {
            protected function getUser(): ?\Symfony\Component\Security\Core\User\UserInterface { return null; }
            protected function isGranted(mixed $attribute, mixed $subject = null): bool { return $attribute === 'ROLE_ADMIN'; }
        };
        $controller->setContainer(new Container());
        $details = new UnitDetailsService($em);
        $first = (new Condo())->setCondoName('A')->setCity('Playa del Carmen');
        $second = (new Condo())->setCondoName('B')->setCity('Tulum');
        $client = (new Client())->setClientCode('TEST')->setName('Example');
        $unit = (new Unit())->setUnitName('Suite')->setStatus('Onboarding')->setPrivateIcalEnabled(false)
            ->setAirbnbPayRoute('Host')->setPaymentType('OWNERS2');
        foreach ([$first, $second, $client, $unit] as $entity) $em->persist($entity);
        $em->flush();
        $id = $unit->getId();
        $em->clear();
        $patch = static function (?string $card, array $data, int $expected = 200) use ($em, $controller, $details, $id): Unit {
            $request = Request::create('/', 'PATCH', content: json_encode($data));
            $response = $card ? $controller->unitCard($id, $card, $request, $details, $em)
                : $controller->updateUnit($id, $request, $em);
            self::assertSame($expected, $response->getStatusCode());
            $em->clear();
            return $em->find(Unit::class, $id);
        };
        $unit = $patch('identity', ['condo_id'=>$first->getId(), 'status'=>'Active']);
        self::assertFalse($unit->isPrivateIcalEnabled());
        self::assertSame('Playa del Carmen', $unit->getCity());
        self::assertSame('A', $unit->getCondo()->getCondoName());
        $code = ['common_area_code'=>'0012#*'];
        self::assertSame('0012#*', $patch('access', $code)->getCommonAreaCode());
        $readAccess = $controller->unitCard($id, 'access', Request::create('/'), $details, $em);
        self::assertTrue($readAccess->headers->hasCacheControlDirective('no-store'));
        self::assertSame('0012#*', json_decode($readAccess->getContent(), true)['common_area_code']);
        self::assertStringNotContainsString('0012#*', $controller->editData($id, $details)->getContent());
        self::assertStringNotContainsString('0012#*', $controller->getAdminOverview($id, $details, $em)->getContent());
        self::assertSame('0012#*', $patch('identity', $code, 400)->getCommonAreaCode());
        self::assertSame('0012#*', $patch(null, $code, 400)->getCommonAreaCode());
        self::assertSame('0012#*', $patch('access', ['common_area_code'=>str_repeat('a',256)], 400)->getCommonAreaCode());
        self::assertSame('0012#*', $patch('access', ['access_code'=>'005'])->getCommonAreaCode());
        self::assertSame('0', $patch('access', ['common_area_code'=>'0'])->getCommonAreaCode());
        self::assertNull($patch('access', ['common_area_code'=>''])->getCommonAreaCode());
        $unit = $patch(null, ['condo_id'=>$second->getId(), 'city'=>'Wrong']);
        self::assertSame($second->getId(), $unit->getCondoId());
        self::assertSame('Tulum', $unit->getCity());
        self::assertFalse($unit->isPrivateIcalEnabled());
        $unit = $patch('management', ['client_id'=>$client->getId(), 'cleaning_fee'=>0]);
        self::assertSame($client->getId(), $unit->getClient()->getId());
        self::assertSame('Host', $unit->getAirbnbPayRoute());
        $unit = $patch('management', ['payment_type'=>'CLIENT']);
        self::assertSame('Client', $unit->getAirbnbPayRoute());
        self::assertSame('CLIENT', $unit->getPaymentType());
        self::assertSame('Tulum', $patch(null, ['condo_id'=>99999], 400)->getCity());
        self::assertSame($client->getId(), $patch(null, ['client_id'=>99999], 400)->getClient()->getId());
        $unit = $patch('identity', ['condo_id'=>null]);
        self::assertNull($unit->getCondo());
        self::assertSame('Tulum', $unit->getCity());
        $options = static fn (string $city) => array_column(json_decode($controller->getUnitOptions(
            Request::create('/', 'GET', ['city'=>$city]), $em
        )->getContent(), true), 'id');
        $identity = static fn () => json_decode($controller->unitCard(
            $id, 'identity', Request::create('/'), $details, $em
        )->getContent(), true);
        self::assertSame([$id], $options('Tulum'));
        self::assertSame('Tulum', $identity()['city']);
        foreach (['identity', null] as $card) {
            $unit = $patch($card, ['city'=>'Playa del Carmen']);
            self::assertNull($unit->getCondo());
            self::assertSame('Playa del Carmen', $unit->getCity());
            self::assertSame([$id], $options('Playa del Carmen'));
            self::assertSame([], $options('Tulum'));
            $unit = $patch($card, ['condo_id'=>$second->getId()]);
            self::assertSame('Tulum', $unit->getCity());
            $unit = $patch($card, ['condo_id'=>$first->getId()]);
            self::assertSame('Playa del Carmen', $unit->getCity());
            $unit = $patch($card, ['unit_floor'=>'4']);
            self::assertSame($first->getId(), $unit->getCondoId());
            self::assertSame('Playa del Carmen', $unit->getCity());
            self::assertSame($client->getId(), $unit->getClient()->getId());
            self::assertSame('Playa del Carmen', $patch($card, ['city'=>'Tulum'])->getCity());
            $unit = $patch($card, ['condo_id'=>null]);
            self::assertNull($unit->getCondo());
            self::assertSame('Playa del Carmen', $identity()['city']);
            self::assertSame([$id], $options('Playa del Carmen'));
            self::assertSame('Tulum', $patch($card, ['city'=>'Tulum'])->getCity());
        }
        $patch(null, ['condo_id'=>$second->getId()]);
        self::assertSame('Tulum', $patch(null, ['condo_id'=>null, 'city'=>''])->getCity());
        self::assertSame('Tulum', $patch('identity', ['unit_number'=>'10'])->getCity());
        self::assertTrue($patch(null, ['private_ical_enabled'=>true])->isPrivateIcalEnabled());
        $unit = $patch('identity', ['status'=>'Inactive']);
        self::assertFalse($unit->isPrivateIcalEnabled());
        self::assertSame([], $options('Tulum'));
        $end = $unit->getDateEnded()->format('Y-m-d');
        self::assertFalse($patch(null, ['private_ical_enabled'=>true], 409)->isPrivateIcalEnabled());
        foreach (['identity', null] as $card) {
            $unit = $patch($card, ['status'=>'Active', 'unit_name'=>'Changed'], 409);
            self::assertSame('Suite', $unit->getUnitName());
            self::assertSame('Inactive', $unit->getStatus());
            self::assertSame($end, $unit->getDateEnded()->format('Y-m-d'));
        }

        // Reading a configured unit must never make Doctrine write its projected fields on flush.
        $files = new PrivateFiles(':memory:');
        $plans = new RoomPlan($files);
        $source = ['type'=>'Studio','pax'=>3,'baths'=>1];
        $input = $plans->read($id, $source);
        $input['layout'] = $input['configuration']['layout'];
        $input['rooms'][0]['beds'] = ['queen'=>2];
        $plans->save($id, $source, $input);
        $projection = new LayoutProjection(fn () => $files);
        $em->getEventManager()->addEventListener(['postLoad','preUpdate'], $projection);
        $columns = 'SELECT type,pax,baths,beds,bed_config,parking FROM unit WHERE id=?';
        $original = $connection->fetchAssociative($columns, [$id]);
        $em->clear();
        $unit = $patch(null, ['notes'=>'Only notes changed']);
        self::assertSame('Only notes changed', $unit->getNotes());
        self::assertSame('Studio', $unit->getType());
        self::assertSame(2, $unit->getBeds());
        self::assertSame(3, $unit->getPax());
        self::assertSame($original, $connection->fetchAssociative($columns, [$id]));
        $patch(null, ['baths'=>5], 409);
        self::assertSame($original, $connection->fetchAssociative($columns, [$id]));
    }
}

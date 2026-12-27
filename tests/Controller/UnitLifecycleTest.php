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
        $controller = new UnitsController();
        $controller->setContainer(new Container());
        $details = new UnitDetailsService($em);
        $first = (new Condo())->setCondoName('A')->setCity('Playa');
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
        self::assertSame('Playa', $unit->getCity());
        self::assertSame('A', $unit->getCondo()->getCondoName());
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
        self::assertNull($unit->getCity());
        self::assertTrue($patch(null, ['private_ical_enabled'=>true])->isPrivateIcalEnabled());
        $unit = $patch('identity', ['status'=>'Inactive']);
        self::assertFalse($unit->isPrivateIcalEnabled());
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

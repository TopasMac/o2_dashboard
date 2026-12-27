<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Entity\Unit;
use App\Service\PropertyPhotos\{CondoAmenities, LayoutProjection, RoomPlan};
use App\Service\Storage\PrivateFiles;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\Event\{PostLoadEventArgs, PreUpdateEventArgs};
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\{BadRequestHttpException, ConflictHttpException};

final class LayoutProjectionTest extends TestCase
{
    public function testStudioAndLegacyReaders(): void
    {
        $files = new PrivateFiles(':memory:');
        $projection = new LayoutProjection(fn () => $files);
        $plan = new RoomPlan($files);
        $source = ['type'=>'Studio', 'baths'=>0, 'pax'=>2];
        $initial = $plan->read(1, $source);
        $initial['layout'] = $initial['configuration']['layout'];
        $initial['rooms'][0]['beds'] = ['queen'=>1, 'single'=>2];
        $plan->save(1, $source, $initial);
        $em = $this->createMock(EntityManagerInterface::class);
        $unit = (new Unit())->setType('1 Bdr')->setBaths(2)->setBeds(1)->setPax(5);
        (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, 1);
        $projection->postLoad(new PostLoadEventArgs($unit, $em));
        self::assertSame('Studio', $unit->getType());
        self::assertSame(0, $unit->getBaths());
        self::assertSame(2, $unit->getPax());
        self::assertSame(3, $unit->getBedConfigTotalBeds());
        self::assertSame(3, $unit->getBeds());
        self::assertSame(1, (new \ReflectionProperty(Unit::class, 'beds'))->getValue($unit));
        $rows = [['unit_id'=>1,'unit_type'=>'1 Bdr'], ['unit_id'=>2,'unit_type'=>'4 Bdr']];
        self::assertSame(['Studio','4 Bdr'], array_column($projection->projectTypes($rows, 'unit_id','unit_type'), 'unit_type'));
        self::assertSame('Studio', $projection->projectTypes([['id'=>1,'type'=>'1 Bdr']])[0]['type']);
        $db = $this->createMock(\Doctrine\DBAL\Connection::class);
        $db->method('fetchAllAssociative')->willReturnOnConsecutiveCalls(
            [['id'=>1, 'type'=>'1 Bdr']], [], [], [['unit_id'=>1, 'unit_type'=>'1 Bdr']], [['unit_id'=>1, 'unit_type'=>'1 Bdr']]
        );
        $portfolio = new \App\Controller\Api\PortfolioPerformanceController($projection);
        self::assertSame('Studio', json_decode($portfolio($db)->getContent(), true)['units'][0]['type']);
        $timeline = new \App\Controller\BookingsTimelineController($db, $projection);
        $request = new \Symfony\Component\HttpFoundation\Request(['unitId'=>1,'start'=>'2026-12-01','end'=>'2026-12-31']);
        foreach ([$timeline($request), $timeline->calendarByUnit($request)] as $response) {
            self::assertSame('Studio', json_decode($response->getContent(), true)[0]['unit_type']);
        }
        $changes = ['notes'=>['a','b']];
        $projection->preUpdate(new PreUpdateEventArgs($unit, $em, $changes));
        $changes = ['bedConfig'=>[[], [['type'=>'king']]]];
        $this->expectException(ConflictHttpException::class);
        $projection->preUpdate(new PreUpdateEventArgs($unit, $em, $changes));
    }

    public function testParkingAndUnknownValuesRemainDistinct(): void
    {
        $files = new PrivateFiles(':memory:');
        $projection = new LayoutProjection(fn () => $files);
        $plan = new RoomPlan($files);
        $initial = $plan->read(1, []);
        $initial['layout'] = $initial['configuration']['layout'] + ['parking'=>1];
        $plan->save(1, [], $initial);
        $unit = (new Unit())->setType('Studio')->setPax(2)->setParking('No');
        $condo = new \App\Entity\Condo();
        (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, 1);
        (new \ReflectionProperty($condo, 'id'))->setValue($condo, 7);
        $unit->setCondo($condo);
        $event = new PostLoadEventArgs($unit, $this->createMock(EntityManagerInterface::class));
        $revision = 0;
        foreach (['none'=>'No','firstCome'=>'First come, first served','assigned'=>'Assigned'] as $mode=>$expected) {
            CondoAmenities::save($files->db, 7, ['revision'=>$revision++, 'amenities'=>['parking'=>$mode]]);
            $projection->reset();
            $projection->postLoad($event);
            self::assertSame($expected, $unit->getParking());
            self::assertNull($unit->getPax());
            self::assertNull($unit->getType());
            self::assertSame(0, $unit->getBeds());
        }
    }

    public function testInvalidNewBedTypesRollback(): void
    {
        $plans = new RoomPlan(new PrivateFiles(':memory:'));
        $source = ['type'=>'1 Bdr'];
        $before = $plans->read(1, $source);
        foreach ([[0,'crib'],[0,'air_mattress'],[1,'king']] as [$index,$type]) {
            $input = $before;
            $input['rooms'][$index]['beds'] = [$type=>1];
            try {
                $plans->save(1, $source, $input);
                self::fail('Invalid new bed assignment accepted');
            } catch (BadRequestHttpException) {
                self::assertSame($before, $plans->read(1, $source));
            }
        }
    }
}

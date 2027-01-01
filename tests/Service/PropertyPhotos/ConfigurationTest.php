<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Service\Storage\PrivateFiles;
use App\Service\PropertyPhotos\RoomPlan;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final class ConfigurationTest extends TestCase
{
    public function testPatioAndSharedAreasStayScoped(): void
    {
        $files = new PrivateFiles(':memory:');
        $plan = new RoomPlan($files);
        $layout = $plan->read(1, [])['configuration']['layout'];
        $layout['outdoor'] = 'patio';
        $saved = $plan->save(1, [], ['revision'=>0, 'layout'=>$layout,
            'rooms'=>[['type'=>'patio','beds'=>[], 'customName'=>'']]]);
        self::assertSame('Patio', $saved['rooms'][0]['name']);
        self::assertArrayNotHasKey('gym', $saved['types']);
        $amenities = ['gym'=>true, 'exterior'=>true, 'gameRoom'=>true, 'movieTheater'=>true, 'elevator'=>true, 'security'=>true];
        \App\Service\PropertyPhotos\CondoAmenities::save($files->db, 1, compact('amenities') + ['revision'=>0]);
        self::assertArrayNotHasKey('elevator', $saved['types']);
        self::assertTrue(\App\Service\PropertyPhotos\CondoAmenities::brief($files->db, 1)['enabledAmenities']['Elevator']);
        self::assertTrue(\App\Service\PropertyPhotos\CondoAmenities::brief($files->db, 1)['enabledAmenities']['Security']);
        self::assertNotContains('Security', \App\Service\PropertyPhotos\CondoAmenities::areas($files->db, 1));
        self::assertNotContains('Elevator', \App\Service\PropertyPhotos\CondoAmenities::areas($files->db, 1));
        self::assertContains('Exterior', \App\Service\PropertyPhotos\CondoAmenities::areas($files->db, 1));
        $this->expectException(BadRequestHttpException::class);
        \App\Service\PropertyPhotos\CondoAmenities::validateSettings(['amenities'=>['living'=>true], 'revision'=>1]);
    }

    public function testPartialLayoutAndRevisionProtection(): void
    {
        $files = new PrivateFiles(':memory:');
        $plans = new RoomPlan($files);
        $source = ['type'=>'Studio','baths'=>null,'pax'=>2];
        $initial = $plans->read(42, $source);
        self::assertSame(['layout'], array_keys($initial['configuration']));
        $input = ['revision'=>0, 'layout'=>$initial['configuration']['layout'], 'rooms'=>$initial['rooms']];
        self::assertNull($input['layout']['bathroom']);
        self::assertSame(0, $input['layout']['bedroom']);
        $input['rooms'][0]['beds'] = ['queen'=>1];
        $draft = $plans->save(42, $source, $input);
        self::assertSame($draft, $plans->read(42, $source));
        $input['revision'] = 1;
        $input['rooms'] = $draft['rooms'];
        $input['layout'] = array_map(fn($value) => $value ?? 0, $input['layout']);
        $input['layout']['outdoor'] = 'none';
        $input['layout']['cooking'] = 'kitchenette';
        $input['rooms'][] = ['type'=>'kitchenette', 'beds'=>[], 'customName'=>''];
        $saved = $plans->save(42, $source, $input);
        self::assertSame($draft['rooms'][0], $saved['rooms'][0]);
        self::assertSame('Kitchenette', $saved['rooms'][1]['name']);
        $this->expectException(ConflictHttpException::class);
        $plans->save(42, $source, $input);
    }

    public function testOfficeAreaKeepsItsIdWhenReclassified(): void
    {
        $plans = new RoomPlan(new PrivateFiles(':memory:'));
        $layout = $plans->read(42, [])['configuration']['layout'];
        self::assertNull($layout['office']);
        $layout['office'] = 2;
        $rooms = [['type'=>'office_area','beds'=>[],'customName'=>'']];
        $draft = $plans->save(42, [], ['revision'=>0,'layout'=>$layout,'rooms'=>$rooms]);
        $layout['office'] = 1;
        $rooms = $draft['rooms'];
        $rooms[0]['type'] = 'office';
        $saved = $plans->save(42, [], ['revision'=>1,'layout'=>$layout,'rooms'=>$rooms]);
        self::assertSame($rooms[0]['id'], $saved['rooms'][0]['id']);
        self::assertSame('Office', $saved['rooms'][0]['name']);
    }

    public function testBreakfastBarUsesDiningAreaAndValidatesSeats(): void
    {
        $plans = new RoomPlan(new PrivateFiles(':memory:'));
        $layout = $plans->read(42, [])['configuration']['layout'];
        $layout['dining'] = 3;
        $layout['dining_seats'] = 2;
        $rooms = [['type'=>'dining_area','beds'=>[],'customName'=>'']];
        $plans->save(42, [], ['revision'=>0,'layout'=>$layout,'rooms'=>$rooms]);
        self::assertSame($layout, $plans->read(42, [])['configuration']['layout']);
        foreach ([0, -1, 1.5, 1000] as $invalid) {
            $layout['dining_seats'] = $invalid;
            try {
                $plans->save(42, [], ['revision'=>1,'layout'=>$layout,'rooms'=>$rooms]);
                self::fail('Invalid seat count accepted');
            } catch (BadRequestHttpException) {
                self::assertSame(1, $plans->read(42, [])['revision']);
            }
        }
    }

    public function testDiningAreaKeepsItsIdWhenReclassified(): void
    {
        $plans = new RoomPlan(new PrivateFiles(':memory:'));
        $layout = $plans->read(42, [])['configuration']['layout'];
        self::assertNull($layout['dining']);
        $layout['dining'] = 2;
        $rooms = [['type'=>'dining_area','beds'=>[],'customName'=>'']];
        $draft = $plans->save(42, [], ['revision'=>0,'layout'=>$layout,'rooms'=>$rooms]);
        $layout['dining'] = 1;
        $rooms = $draft['rooms'];
        $rooms[0]['type'] = 'dining';
        $saved = $plans->save(42, [], ['revision'=>1,'layout'=>$layout,'rooms'=>$rooms]);
        self::assertSame($rooms[0]['id'], $saved['rooms'][0]['id']);
        self::assertSame('Dining Room', $saved['rooms'][0]['name']);
    }

    public function testJacuzziKeepsItsIdWhenReclassified(): void
    {
        $plans = new RoomPlan(new PrivateFiles(':memory:'));
        $layout = $plans->read(42, [])['configuration']['layout'];
        self::assertNull($layout['pool']);
        $layout['pool'] = 2;
        $rooms = [['type'=>'jacuzzi','beds'=>[],'customName'=>'']];
        $draft = $plans->save(42, [], ['revision'=>0,'layout'=>$layout,'rooms'=>$rooms]);
        $layout['pool'] = 1;
        $rooms = $draft['rooms'];
        $rooms[0]['type'] = 'pool';
        $saved = $plans->save(42, [], ['revision'=>1,'layout'=>$layout,'rooms'=>$rooms]);
        self::assertSame($rooms[0]['id'], $saved['rooms'][0]['id']);
        self::assertSame('Private Pool', $saved['rooms'][0]['name']);
    }

    public function testMismatchedLayoutIsRejected(): void
    {
        $plans = new RoomPlan(new PrivateFiles(':memory:'));
        $initial = $plans->read(42, ['type'=>'1 Bdr']);
        $layout = $initial['configuration']['layout'];
        $layout['bedroom'] = 2;
        $this->expectException(BadRequestHttpException::class);
        $plans->save(42, [], ['revision'=>0, 'layout'=>$layout, 'rooms'=>$initial['rooms']]);
    }
}

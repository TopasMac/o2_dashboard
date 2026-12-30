<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Service\PropertyPhotos\{Gallery, RoomPlan, UnitPictures};
use App\Service\Storage\PrivateFiles;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

final class PhotoTourTest extends TestCase
{
    public function testExistingStudioKeepsBedsPhotoAndDescription(): void
    {
        $files = new PrivateFiles(':memory:');
        $plans = new RoomPlan($files);
        $gallery = new Gallery($files);
        $source = ['type'=>'Studio'];
        $plan = $plans->read(1, $source);
        $plan['rooms'][0]['beds'] = ['king'=>1];
        $saved = $plans->save(1, $source, $plan);
        $id = $saved['rooms'][0]['id'];
        $files->db->update('unit_room', ['display_name'=>'Studio'], ['id'=>$id]);
        $gallery->saveArea('unit', 1, ['key'=>$id,'description'=>'King bed','descriptionEs'=>'Cama king']);
        $gallery->upload('unit', 1, 7, $this->image(38), $id);
        $read = $plans->read(1, $source);
        self::assertSame(0, $read['configuration']['layout']['bedroom']);
        self::assertSame(['Sleeping Area'], array_column($read['rooms'], 'name'));
        self::assertSame(['king'=>1], $read['rooms'][0]['beds']);
        self::assertSame($id, $gallery->areas('unit', 1)[0]['key']);
        $photo = $gallery->photos('unit', 1)[0];
        self::assertSame($id, $photo['roomId']);
        self::assertSame('Sleeping Area', $photo['division']);
    }

    private function image(int $width): string
    {
        ob_start();
        imagepng(imagecreatetruecolor($width, 30));
        return ob_get_clean();
    }

    public function testArchiveMoveAndAtomicDeletion(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $pictures = new UnitPictures($files, $gallery);
        $a = $gallery->upload('unit', 1, 7, $this->image(21), 'other', 'a.png');
        $b = $gallery->upload('unit', 1, 7, $this->image(22));
        $c = $gallery->upload('condo', 9, 7, $this->image(23), area: 'Gym');
        $view = $pictures->view(1, 9);
        $apply = function ($action, $ids, $extra = []) use (&$view, $pictures) {
            $view = $pictures->update(1, 9, 7, compact('action', 'ids') + ['revision'=>$view['revision']] + $extra);
        };
        $apply('bulk', [$a,$b,$c], ['add'=>['HausIn']]);
        $apply('tourCover', [$a]);
        $apply('archive', [$a,$b]);
        self::assertSame([$c], $view['channels']['Internal']['order']);
        self::assertSame('other', array_column($view['archive'], 'roomId', 'id')[$a]);
        $apply('restore', [$a,$b], ['roomId'=>'other']);
        self::assertSame(['other','other'], array_column(array_slice($view['active'],0,2),'roomId'));
        $apply('archive', [$a]);
        try {
            $apply('delete', [$b,$a]);
            self::fail('Mixed stale selection should fail');
        } catch (BadRequestHttpException) {
            self::assertSame($view, $pictures->view(1, 9));
        }
        $apply('delete', [$a], ['archived'=>true]);
        try {
            $apply('delete', [$b,$c]);
            self::fail('Shared items must protect the entire selection');
        } catch (BadRequestHttpException) {
            self::assertSame($view, $pictures->view(1, 9));
        }
        $gallery->change('condo', 9, 7, $c, ['action'=>'delete']);
        $view = $pictures->view(1, 9);
        $apply('delete', [$b]);
        self::assertSame([], $view['active']);
        self::assertSame([], $view['archive']);
        self::assertSame([], $pictures->view(2, 9)['active']);
        foreach (['photos','objects','picture_channels','photo_room','tour_photo','photo_upload_names'] as $table) {
            self::assertSame(0, (int) $files->db->fetchOne("SELECT COUNT(*) FROM $table"));
        }
    }

    public function testTourIsIndependentOfChannelsAndDuplicatesStayPut(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $pictures = new UnitPictures($files, $gallery);
        $plans = new RoomPlan($files);
        $source = ['type'=>'1 Bdr', 'baths'=>1];
        $rooms = $plans->save(1, $source, $plans->read(1, $source))['rooms'];
        $bed = $rooms[0]['id'];
        $bath = $rooms[1]['id'];
        $a = $gallery->upload('unit', 1, 7, $this->image(21), $bed);
        $b = $gallery->upload('unit', 1, 7, $this->image(22));
        $c = $gallery->upload('unit', 1, 7, $this->image(23), 'other');
        self::assertSame($a, $gallery->upload('unit', 1, 7, $this->image(21), $bath));
        $view = $pictures->view(1, null);
        self::assertSame([$bed, null, 'other'], array_column($view['active'], 'roomId'));
        $apply = function (string $action, array $ids, array $patch = []) use ($pictures, &$view) {
            $view = $pictures->update(1, null, 7, ['action'=>$action, 'ids'=>$ids, 'revision'=>$view['revision']] + $patch);
        };
        $apply('bulk', [$a,$b,$c], ['add'=>['Airbnb','HausIn']]);
        $apply('cover', [$c], ['channel'=>'Airbnb']);
        $channels = $view['channels'];
        $apply('bulk', [$b,$c], ['roomId'=>$bed]);
        $apply('tourCover', [$b]);
        $apply('tourOrder', [$c,$a,$b]);
        self::assertSame([1,2,0], array_column($view['active'], 'tourPosition'));
        self::assertSame([0,1,0], array_column($view['active'], 'tourCover'));
        $apply('bulk', [$b], ['roomId'=>'other']);
        self::assertNull($view['active'][1]['tourCover']);
        self::assertSame('Other', $view['active'][1]['division']);
        $apply('bulk', [$a,$b], ['roomId'=>null]);
        self::assertSame([null,null,$bed], array_column($view['active'], 'roomId'));
        self::assertSame($channels, $view['channels']);
        $this->expectException(BadRequestHttpException::class);
        $apply('tourOrder', [$a,$b,$c]);
    }

    public function testForeignRoomUploadRollsBack(): void
    {
        $files = new PrivateFiles(':memory:');
        $plans = new RoomPlan($files);
        $source = ['type'=>'Studio'];
        $room = $plans->save(1, $source, $plans->read(1, $source))['rooms'][0];
        try {
            (new Gallery($files))->upload('unit', 2, 7, $this->image(30), $room['id']);
            self::fail('Foreign room accepted');
        } catch (BadRequestHttpException) {
            self::assertSame(0, (int) $files->db->fetchOne('SELECT COUNT(*) FROM files'));
        }
    }
}

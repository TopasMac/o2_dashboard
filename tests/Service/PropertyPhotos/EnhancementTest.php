<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Service\PropertyPhotos\{Gallery, RoomPlan, UnitPictures};
use App\Service\Storage\PrivateFiles;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

final class EnhancementTest extends TestCase
{
    public function testLegacyAdjustmentsRemainReadOnly(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $pictures = new UnitPictures($files, $gallery);
        $plans = new RoomPlan($files);
        $source = ['type'=>'Studio'];
        $room = $plans->save(1, $source, $plans->read(1, $source))['rooms'][0]['id'];
        ob_start();
        imagepng(imagecreatetruecolor(40, 30));
        $original = ob_get_clean();
        $id = $gallery->upload('unit', 1, 7, $original, $room);
        $preview = $gallery->read('unit', 1, $id, 'preview');
        $gallery->change('unit', 1, 7, $id, [
            'action'=>'edit', 'caption'=>'Studio', 'alt'=>'Bed', 'labels'=>['Airbnb'],
        ]);
        $view = $pictures->view(1, null);
        $channels = $view['channels'];
        $apply = function ($settings) use ($pictures, $id, &$view) {
            $view = $pictures->update(1, null, 7, [
                'action'=>'edit', 'ids'=>[$id], 'adjustments'=>$settings, 'revision'=>$view['revision'],
            ]);
        };
        $settings = ['exposure'=>20, 'interior'=>70, 'shadows'=>15, 'angle'=>-2, 'lens'=>1];
        $files->db->insert('photo_adjustments', ['photo_id'=>$id, 'settings'=>json_encode($settings)]);
        self::assertSame($settings, $pictures->view(1, null)['active'][0]['adjustments']);
        self::assertSame($original, $gallery->read('unit', 1, $id, 'original')['bytes']);
        self::assertSame($preview, $gallery->read('unit', 1, $id, 'preview'));
        $gallery->change('unit', 1, 7, $id, [
            'action'=>'edit', 'caption'=>'Updated', 'alt'=>'Bed', 'labels'=>['Airbnb'],
        ]);
        $view = $pictures->view(1, null);
        self::assertSame($settings, $view['active'][0]['adjustments']);
        try {
            $apply(['exposure'=>10]);
            self::fail('Legacy controls should be read-only');
        } catch (BadRequestHttpException) {
            self::assertSame($view, $pictures->view(1, null));
        }
        self::assertSame('Updated', $view['active'][0]['caption']);
        self::assertSame($room, $view['active'][0]['roomId']);
        self::assertSame($channels, $view['channels']);
        self::assertSame($original, $gallery->read('unit', 1, $id, 'original')['bytes']);
    }
}

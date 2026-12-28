<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Service\Storage\PrivateFiles;
use App\Service\PropertyPhotos\{Gallery, RoomPlan};
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

final class RoomPlanTest extends TestCase
{
    public function testFourBedroomLimit(): void
    {
        $plans = new RoomPlan(new PrivateFiles(':memory:'));
        $source = ['type'=>'4 Bdr'];
        $plan = $plans->read(1, $source);
        self::assertSame(4, $plan['configuration']['layout']['bedroom']);
        $plan['rooms'][] = $plan['rooms'][0];
        $this->expectException(BadRequestHttpException::class);
        $plans->save(1, $source, $plan);
    }

    public function testInvalidPlansDoNotChangeSuggestions(): void
    {
        $plans = new RoomPlan(new PrivateFiles(':memory:'));
        $source = ['type'=>'2 Bdr','baths'=>1];
        $plan = $plans->read(1, $source);
        foreach ([['beds'=>['king'=>0]], ['beds'=>['unknown'=>1]], ['id'=>1], ['type'=>'invalid']] as $invalid) {
            $input = $plan;
            $input['rooms'][0] = $invalid + $input['rooms'][0];
            try {
                $plans->save(1, $source, $input);
                self::fail('Invalid layout accepted');
            } catch (BadRequestHttpException) {
                self::assertSame($plan, $plans->read(1, $source));
            }
        }
    }

    public function testSuggestionsAndNumberedBedroomWithLegacyName(): void
    {
        $files = new PrivateFiles(':memory:');
        $plans = new RoomPlan($files);
        $source = ['type'=>'1 Bdr','baths'=>1];
        $plan = $plans->read(1, $source);
        self::assertNull($plan['configuration']['layout']['cooking']);
        self::assertSame(['Bedroom 1','Bathroom','Living Room'], array_column($plan['rooms'],'name'));
        self::assertSame(['Sleeping Area'], array_column($plans->read(2,['type'=>'Studio','baths'=>null])['rooms'],'name'));
        self::assertSame([], $plans->read(2,['type'=>null,'baths'=>null])['rooms']);
        $plan['rooms'][0]['beds'] = ['king'=>1,'single'=>2];
        $saved = $plans->save(1,$source,$plan);
        $roomId = $saved['rooms'][0]['id'];
        $gallery = new Gallery($files);
        ob_start();
        imagepng(imagecreatetruecolor(40,40));
        $image = ob_get_clean();
        $photo = $gallery->upload('unit',1,7,$image);
        $patch = ['action'=>'edit','roomId'=>$roomId,'labels'=>[],'alt'=>'','caption'=>'','division'=>''];
        $gallery->change('unit',1,7,$photo,$patch);
        $saved['rooms'][0]['customName'] = 'Main Bedroom';
        $plans->save(1,$source,$saved);
        self::assertSame('Bedroom 1',$gallery->photos('unit',1)[0]['division']);
        $after = $plans->read(1,['type'=>'Studio','baths'=>null]);
        self::assertCount(3,$after['rooms']);
        self::assertSame(['king'=>1,'single'=>2],$after['rooms'][0]['beds']);
        $removed = $after;
        array_shift($removed['rooms']);
        try {
            $plans->save(1,$source,$removed);
            self::fail('Removed a linked room');
        } catch (BadRequestHttpException) {
            self::assertSame($roomId, $plans->read(1,$source)['rooms'][0]['id']);
        }
        $second = ['type'=>'bedroom', 'customName'=>'', 'beds'=>['queen'=>1]];
        array_unshift($after['rooms'], $second);
        $reordered = $plans->save(1,$source,$after);
        self::assertSame('Bedroom 1', $reordered['rooms'][0]['name']);
        self::assertSame($roomId, $reordered['rooms'][1]['id']);
        self::assertSame(['king'=>1,'single'=>2], $reordered['rooms'][1]['beds']);
        self::assertSame('Bedroom 2', $gallery->photos('unit',1)[0]['division']);
        self::assertArrayNotHasKey('primary', $reordered['rooms'][0]);
        self::assertSame($reordered['rooms'][0]['id'], $files->db->fetchOne('SELECT id FROM unit_room WHERE active=1 AND is_primary=1'));
        $other = $gallery->upload('unit',2,7,$image);
        $this->expectException(BadRequestHttpException::class);
        $gallery->change('unit',2,7,$other,$patch);
    }
}

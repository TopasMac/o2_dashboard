<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Service\PropertyPhotos\Gallery;
use App\Service\PropertyPhotos\UnitPictures;
use App\Service\Storage\PrivateFiles;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final class ChannelTest extends TestCase
{
    public function testSharedSourceAndIndependentArrangements(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $pictures = new UnitPictures($files, $gallery);
        ob_start();
        imagepng(imagecreatetruecolor(50, 50));
        $image = ob_get_clean();
        $a = $gallery->upload('unit', 1, 7, $image);
        $b = $gallery->upload('condo', 9, 7, $image, area: 'Gym');
        $view = $pictures->view(1, 9);
        $apply = function (array $patch) use ($pictures, &$view) {
            $view = $pictures->update(1, 9, 7, $patch + ['revision'=>$view['revision']]);
        };
        $apply(['action'=>'bulk', 'ids'=>[$a,$b], 'add'=>['Airbnb','HausIn']]);
        $apply(['action'=>'order', 'channel'=>'Airbnb', 'ids'=>[$b,$a]]);
        $apply(['action'=>'cover', 'channel'=>'Airbnb', 'ids'=>[$b]]);
        self::assertSame([$b,$a], $view['channels']['Airbnb']['order']);
        self::assertSame($b, $view['channels']['Airbnb']['main']);
        foreach (['Internal','HausIn'] as $channel) {
            self::assertSame([$a,$b], $view['channels'][$channel]['order']);
            self::assertSame($a, $view['channels'][$channel]['main']);
        }
        $other = $pictures->view(2, 9);
        self::assertSame([], $other['channels']['Airbnb']['order']);
        self::assertSame([$b], $other['channels']['Internal']['order']);
        self::assertSame([$a], $pictures->view(1, 10)['channels']['Airbnb']['order']);
        $apply(['action'=>'bulk','ids'=>[$b],'remove'=>['Airbnb']]);
        self::assertSame($a, $view['channels']['Airbnb']['main']);
        self::assertSame([$a,$b], $view['channels']['HausIn']['order']);
        $apply(['action'=>'archive','ids'=>[$a]]);
        self::assertNull($view['channels']['Airbnb']['main']);
        self::assertSame($b, $view['channels']['HausIn']['main']);
        $apply(['action'=>'restore','ids'=>[$a]]);
        self::assertCount(2, $view['active']);
        self::assertSame(2, (int)$files->db->fetchOne('SELECT COUNT(*) FROM files'));
        $this->expectException(BadRequestHttpException::class);
        $pictures->update(2, 9, 7, ['revision'=>$other['revision'],'action'=>'bulk','ids'=>[$b,$a],'division'=>'Wrong']);
    }

    public function testAtomicChangesAndSharedArchive(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $pictures = new UnitPictures($files, $gallery);
        ob_start();
        imagepng(imagecreatetruecolor(20, 30));
        $image = ob_get_clean();
        $unit = $gallery->upload('unit', 1, 1, $image);
        $shared = $gallery->upload('condo', 8, 1, $image, area: 'Gym');
        $foreign = $gallery->upload('condo', 9, 1, $image);
        $first = $pictures->view(1, 8);
        foreach ([
            ['action'=>'bulk', 'ids'=>[$unit,$foreign], 'add'=>['Airbnb']],
            ['action'=>'delete', 'ids'=>[$shared]],
            ['action'=>'archive', 'ids'=>[$unit,$shared]],
            ['action'=>'bulk', 'ids'=>[$shared], 'division'=>'Other'],
            ['action'=>'edit', 'ids'=>[$shared], 'caption'=>'Changed'],
            ['action'=>'order', 'ids'=>[$unit]],
            ['action'=>'order', 'ids'=>[$unit,$unit]],
            ['action'=>'cover', 'channel'=>'HausIn', 'ids'=>[$shared]],
            ['action'=>'edit', 'ids'=>[$shared], 'add'=>['Airbnb'], 'alt'=>str_repeat('x', 501)],
        ] as $patch) {
            try {
                $pictures->update(1, 8, 1, $patch + ['revision'=>$first['revision']]);
                self::fail('Invalid selection accepted');
            } catch (BadRequestHttpException) {
                self::assertSame($first, $pictures->view(1, 8));
            }
        }
        $other = $pictures->view(2, 8);
        $pictures->update(2, 8, 1, [
            'revision'=>$other['revision'], 'action'=>'bulk', 'ids'=>[$shared], 'add'=>['HausIn'],
        ]);
        $gallery->change('condo', 8, 1, $shared, ['action'=>'archive']);
        self::assertSame([], $pictures->view(2, 8)['channels']['HausIn']['order']);
        self::assertSame([], $pictures->view(1, 8)['archive']);
        $gallery->change('condo', 8, 1, $shared, ['action'=>'restore']);
        $restored = $pictures->view(1, 8);
        self::assertSame([], $restored['channels']['HausIn']['order']);
        self::assertSame([$shared], $pictures->view(2, 8)['channels']['HausIn']['order']);
    }

    public function testUnassignedCondoPhotosStayInCondoUntilAssigned(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $pictures = new UnitPictures($files, $gallery);
        ob_start();
        imagepng(imagecreatetruecolor(24, 24));
        $image = ob_get_clean();
        $unit = $gallery->upload('unit', 1, 1, $image);
        $shared = $gallery->upload('condo', 8, 1, $image);
        self::assertSame([$unit], array_column($pictures->view(1, 8)['active'], 'id'));
        $assign = fn ($area) => $gallery->change('condo', 8, 1, $shared, [
            'action'=>'edit', 'division'=>$area, 'labels'=>[], 'caption'=>'', 'alt'=>'',
        ]);
        $assign('Gym');
        $view = $pictures->view(1, 8);
        $pictures->update(1, 8, 1, ['revision'=>$view['revision'], 'action'=>'bulk',
            'ids'=>[$shared], 'add'=>['Airbnb','HausIn']]);
        $assign('Other');
        $view = $pictures->view(1, 8);
        self::assertSame([$unit], $view['channels']['Internal']['order']);
        self::assertNull($view['channels']['Airbnb']['main']);
        self::assertSame([], $view['channels']['HausIn']['order']);
        self::assertSame([$shared], array_column($gallery->photos('condo', 8), 'id'));
        $assign('Pool');
        self::assertSame([$shared], $pictures->view(1, 8)['channels']['Airbnb']['order']);
    }

    public function testStaleRevision(): void
    {
        $files = new PrivateFiles(':memory:');
        $pictures = new UnitPictures($files, new Gallery($files));
        $this->expectException(ConflictHttpException::class);
        $pictures->update(1, null, 7, ['revision'=>'old']);
    }
}

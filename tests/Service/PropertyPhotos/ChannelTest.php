<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Service\PropertyPhotos\Gallery;
use App\Service\PropertyPhotos\ListingExport;
use App\Service\PropertyPhotos\UnitPictures;
use App\Service\Storage\PrivateFiles;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final class ChannelTest extends TestCase
{
    public function testBriefAndFinalUseDifferentSelectionsAndKeepOriginalBytes(): void
    {
        $gallery = new Gallery(new PrivateFiles(':memory:'));
        $export = new ListingExport($gallery);
        ob_start();
        imagepng(imagecreatetruecolor(20, 30));
        $bytes = ob_get_clean();
        $a = $gallery->upload('unit', 1, 7, $bytes, filename: 'source.png');
        $b = $gallery->upload('condo', 9, 7, $bytes, area: 'Rooftop Pool');
        $c = $gallery->upload('unit', 1, 7, $bytes.'2');
        $d = $gallery->upload('condo', 9, 7, $bytes.'2', area: 'Gym');
        $view = ['unitId'=>1, 'revision'=>'v', 'channels'=>['Airbnb'=>['order'=>[$a,$b],'main'=>$b]],
            'areas'=>[], 'sharedAreas'=>[], 'active'=>[]];
        foreach ([[$a,'Other'],[$b,'Rooftop Pool'],[$c,'Bedroom 2'],[$d,'Gym']] as [$id,$area]) {
            $shared = in_array($id, [$b,$d], true);
            $view['active'][] = ['id'=>$id,'type'=>$shared?'condo':'unit','owner'=>$shared?9:1,
                'division'=>$area,'roomId'=>null,'originalFilename'=>'source.png','hasEnhanced'=>false,
                'alt'=>'<script>bad()</script>','caption'=>'Text','captionEs'=>'','altEs'=>''];
        }
        $facts = [
            'propertyLayout'=>['bedrooms'=>1, 'halfBathrooms'=>0],
            'sleepingArrangements'=>[['room'=>'Bedroom 1', 'beds'=>['king'=>1]]],
            'unitAmenities'=>['unitWide'=>['wifi'=>'yes'], 'areas'=>[['area'=>'Bedroom 1','amenities'=>['safe'=>'yes']]]],
        ];
        foreach (['brief','listing'] as $mode) {
            $response = $export->download($view, ['revision'=>'v','format'=>$mode,'ids'=>[$d],'facts'=>$facts + ['access_code'=>'private']]);
            ob_start();
            $response->sendContent();
            $file = tmpfile();
            fwrite($file, ob_get_clean());
            $zip = new \ZipArchive();
            self::assertTrue($zip->open(stream_get_meta_data($file)['uri']));
            if ($mode === 'brief') {
                $manifest = json_decode($zip->getFromName('brief.json'), true, flags: JSON_THROW_ON_ERROR);
                self::assertSame($facts, $manifest['facts']);
                self::assertSame(['Other','Rooftop Pool','Bedroom 2'], array_column($manifest['photos'], 'area'));
                foreach ($manifest['photos'] as $photo) self::assertNotFalse($zip->getFromName($photo['file']));
            } else {
                self::assertSame(3, $zip->numFiles);
                self::assertSame('01_Rooftop_Pool.png', $zip->getNameIndex(0));
                self::assertSame($bytes, $zip->getFromName('02_Additional_Photos.png'));
                self::assertStringNotContainsString('<script>bad()', $zip->getFromName('Descriptions.html'));
            }
            $zip->close();
            fclose($file);
        }
    }

    public function testListingSelectionIsAtomicAndScopedToOneUnit(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $pictures = new UnitPictures($files, $gallery);
        ob_start();
        imagepng(imagecreatetruecolor(20, 30));
        $image = ob_get_clean();
        $a = $gallery->upload('unit', 1, 7, $image);
        $b = $gallery->upload('condo', 9, 7, $image, area: 'Gym');
        $other = $gallery->upload('condo', 10, 7, $image, area: 'Gym');
        $save = fn ($unit, $ids, $revision) => $pictures->update($unit, 9, 7, [
            'action'=>'airbnbSelection', 'ids'=>$ids, 'revision'=>$revision,
        ]);
        $one = $pictures->view(1, 9);
        $two = $pictures->view(2, 9);
        $save(2, [$b], $two['revision']);
        $new = $save(1, [$a, $b], $one['revision']);
        self::assertSame([$a,$b], $new['channels']['Airbnb']['order']);
        self::assertSame($a, $new['channels']['Airbnb']['main']);
        self::assertSame(['Airbnb'], $new['active'][0]['labels']);
        self::assertSame($one['channels']['Internal'], $new['channels']['Internal']);
        self::assertSame($one['channels']['HausIn'], $new['channels']['HausIn']);
        foreach ([[$a,$other], [$b,$b]] as $invalid) {
            try {
                $save(1, $invalid, $new['revision']);
                self::fail('Invalid selection accepted');
            } catch (BadRequestHttpException) {
                self::assertSame($new, $pictures->view(1, 9));
            }
        }
        $next = $save(1, [$b,$a], $new['revision']);
        self::assertSame($b, $next['channels']['Airbnb']['main']);
        $empty = $save(1, [], $next['revision']);
        self::assertSame([], $empty['channels']['Airbnb']['order']);
        self::assertSame([$b], $pictures->view(2, 9)['channels']['Airbnb']['order']);
        $this->expectException(ConflictHttpException::class);
        $save(1, [$a], $next['revision']);
    }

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
        self::assertSame([$shared], $pictures->view(1, 8)['channels']['Airbnb']['order']);
        $assign('Unassigned');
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

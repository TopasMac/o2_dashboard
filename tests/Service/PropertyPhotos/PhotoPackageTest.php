<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Service\PropertyPhotos\{Gallery, PhotoPackage};
use App\Service\Storage\PrivateFiles;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use ZipArchive;

final class PhotoPackageTest extends TestCase
{
    public function testReviewedUnitZipAppliesOnlyApprovedDecisions(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $service = new PhotoPackage($files, $gallery);
        $pictures = new \App\Service\PropertyPhotos\UnitPictures($files, $gallery);
        $tmp = tmpfile();
        $path = stream_get_meta_data($tmp)['uri'];
        $zip = new ZipArchive();
        self::assertTrue($zip->open($path, ZipArchive::OVERWRITE));
        $rows = $selected = [];
        foreach (['keep','archive','airbnb','airbnb'] as $i=>$decision) {
            ob_start();
            imagepng(imagecreatetruecolor(30 + $i, 24));
            $zip->addFromString("enhanced/$i.png", $bytes = ob_get_clean());
            if ($decision === 'airbnb') $refs[] = 'new:'.hash('sha256', $bytes);
            $fields = ['caption'=>'Kitchen', 'alt'=>'A kitchen', 'disposition'=>$decision];
            $rows[] = $fields + ['originalFilename'=>"$i.png", 'room'=>'Other', 'enhanced'=>"enhanced/$i.png"];
            $selected[] = $fields + ['roomId'=>'other', 'archive'=>$decision === 'archive'];
        }
        $zip->addFromString('metadata.json', json_encode(['unitId'=>1, 'unit'=>'Test', 'reviewedUnit'=>true,
            'gallery'=>['firstFive'=>array_reverse($refs), 'private'=>$refs, 'shared'=>[]],
            'version'=>2, 'photos'=>$rows]));
        $zip->close();
        $send = function ($header) use ($path, $service) {
            $input = fopen('php://memory', 'w+b');
            fwrite($input, json_encode($header)."\n".file_get_contents($path));
            rewind($input);
            return $service->process($input, 1, 'Test', 3);
        };
        $preview = $send(['action'=>'preview']);
        self::assertSame($rows[1]['disposition'], $preview['photos'][1]['disposition']);
        $header = ['action'=>'import', 'revision'=>$preview['revision'], 'digest'=>$preview['digest'], 'selected'=>$selected];
        $bad = $header;
        $bad['selected'][3]['disposition'] = 'keep';
        try {
            $send($bad);
            self::fail('Accepted a decision mismatch');
        } catch (BadRequestHttpException) {
            self::assertSame([], $gallery->photos('unit', 1));
            self::assertSame([], $gallery->photos('unit', 1, true));
        }
        self::assertSame(4, $send($header)['imported']);
        $view = $pictures->view(1, null);
        self::assertSame('other', $view['archive'][0]['roomId']);
        self::assertSame([], $view['archive'][0]['labels']);
        self::assertSame([], $view['active'][0]['labels']);
        self::assertSame(['Airbnb'], $view['active'][1]['labels']);
        self::assertSame(array_reverse(array_column(array_slice($view['active'], 1), 'id')), $view['channels']['Airbnb']['order']);
        self::assertSame([], $view['channels']['HausIn']['order']);
        self::assertSame([true,true,true,true], array_column($send(['action'=>'preview'])['photos'], 'duplicate'));
    }

    public function testUpdateExistingListingAndExportOnlyPendingPhotos(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $service = new PhotoPackage($files, $gallery);
        $pictures = new \App\Service\PropertyPhotos\UnitPictures($files, $gallery);
        $export = new \App\Service\PropertyPhotos\ListingExport($gallery);
        $png = static function ($width) {
            ob_start();
            imagepng(imagecreatetruecolor($width, 24));
            return ob_get_clean();
        };
        $a = $gallery->upload('unit', 1, 3, $png(30), 'other', 'old.png');
        $b = $gallery->upload('unit', 1, 3, $png(31), 'other', 'cover.png');
        $c = $gallery->upload('unit', 1, 3, $png(32), 'other', 'extra.png');
        $view = $pictures->update(1, null, 3, ['action'=>'airbnbSelection','ids'=>[$b,$a],
            'revision'=>$pictures->view(1,null)['revision']]);
        $tmp = tmpfile();
        $path = stream_get_meta_data($tmp)['uri'];
        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::OVERWRITE);
        $zip->addFromString('enhanced/new.png', $new = $png(33));
        $ref = 'new:'.hash('sha256', $new);
        $fields = ['caption'=>'Lobby', 'alt'=>'A door', 'disposition'=>'airbnb'];
        $zip->addFromString('metadata.json', json_encode(['unitId'=>1,'unit'=>'Test','reviewedUnit'=>true,
            'unitUpdate'=>['revision'=>$view['revision'], 'decisions'=>[
                ['id'=>$a,'decision'=>'archive'], ['id'=>$c,'decision'=>'airbnb']]],
            'gallery'=>['private'=>[$b,$c,$ref], 'firstFive'=>[$b,$ref,$c], 'shared'=>[]],
            'version'=>2,'photos'=>[$fields+['room'=>'Other','originalFilename'=>'new.png','enhanced'=>'enhanced/new.png']]]));
        $zip->close();
        $send = function ($header) use ($path, $service) {
            $input = fopen('php://memory', 'w+b');
            fwrite($input, json_encode($header)."\n".file_get_contents($path));
            rewind($input);
            return $service->process($input, 1, 'Test', 3);
        };
        $preview = $send(['action'=>'preview']);
        self::assertCount(2, $preview['changes']);
        $header = ['action'=>'import','revision'=>$preview['revision'],'digest'=>$preview['digest'],
            'selected'=>[$fields+['roomId'=>'other']]];
        try {
            $send($header);
            self::fail('Must confirm changes');
        } catch (BadRequestHttpException) {
            self::assertSame($view['revision'], $pictures->view(1,null)['revision']);
        }
        self::assertSame(1, $send($header+['applyChanges'=>true])['imported']);
        $updated = $pictures->view(1,null)+['unitId'=>1];
        self::assertSame([$a], array_column($updated['archive'],'id'));
        self::assertSame($b, $updated['channels']['Airbnb']['main']);
        self::assertSame(3, count($updated['channels']['Airbnb']['order']));
        $checks = ["photo:$a:0"=>true,"photo:$b:0"=>true, "photo:$c:0"=>true];
        $input = ['revision'=>$updated['revision']];
        ob_start();
        $export->download($updated, $input+['format'=>'pending'], $checks)->sendContent();
        $pending = tmpfile();
        fwrite($pending, ob_get_clean());
        $zip->open(stream_get_meta_data($pending)['uri']);
        self::assertSame(1, $zip->numFiles);
        self::assertSame($new, $zip->getFromIndex(0));
        $zip->close();
        ob_start();
        $export->download($updated, $input+['format'=>'guide'], $checks)->sendContent();
        $html = ob_get_clean();
        self::assertStringContainsString('id="pending"', $html);
        self::assertStringContainsString('old.png', $html);
        $this->expectException(\Symfony\Component\HttpKernel\Exception\ConflictHttpException::class);
        $send(['action'=>'preview']);
    }

    public function testFullReassessmentPreservesIdsAndUpdatesMetadata(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $service = new PhotoPackage($files, $gallery);
        $pictures = new \App\Service\PropertyPhotos\UnitPictures($files, $gallery);
        $files->db->executeStatement('INSERT INTO room_plan VALUES (1,1)');
        $files->db->executeStatement("INSERT INTO unit_room VALUES (7,1,'bedroom',1,1,'','Bedroom 1',1,1)");
        $png = static function ($width) {
            ob_start();
            imagepng(imagecreatetruecolor($width, 24));
            return ob_get_clean();
        };
        $a = $gallery->upload('unit', 1, 3, $png(30), 'other', 'old.png');
        $b = $gallery->upload('unit', 1, 3, $png(31), 'other', 'cover.png');
        $c = $gallery->upload('unit', 1, 3, $png(32), 'other', 'extra.png');
        $view = $pictures->update(1, null, 3, ['action'=>'airbnbSelection','ids'=>[$b,$a],
            'revision'=>$pictures->view(1,null)['revision']]);
        $tmp = tmpfile();
        $path = stream_get_meta_data($tmp)['uri'];
        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::OVERWRITE);
        $zip->addFromString('enhanced/new.png', $new = $png(33));
        $ref = 'new:'.hash('sha256', $new);
        $fields = ['caption'=>'Lobby', 'alt'=>'A door', 'disposition'=>'airbnb'];
        $zip->addFromString('metadata.json', json_encode(['unitId'=>1,'unit'=>'Test','reviewedUnit'=>true,
            'unitUpdate'=>['mode'=>'full','revision'=>$view['revision'], 'decisions'=>array_map(fn($d)=>$d+['room'=>'Other','caption'=>'New caption','alt'=>'New alt'], [
                ['id'=>$a,'decision'=>'archive'], ['id'=>$c,'decision'=>'airbnb','room'=>'Bedroom 1'],['id'=>$b,'decision'=>'airbnb']])],
            'gallery'=>['private'=>[$b,$c,$ref], 'firstFive'=>[$b,$ref,$c], 'shared'=>[]],
            'version'=>2,'photos'=>[$fields+['room'=>'Other','originalFilename'=>'new.png','enhanced'=>'enhanced/new.png']]]));
        $zip->close();
        $send = function ($header) use ($path, $service) {
            $input = fopen('php://memory', 'w+b');
            fwrite($input, json_encode($header)."\n".file_get_contents($path));
            rewind($input);
            return $service->process($input, 1, 'Test', 3);
        };
        $preview = $send(['action'=>'preview']);
        self::assertCount(3, $preview['changes']);
        $header = ['action'=>'import','revision'=>$preview['revision'],'digest'=>$preview['digest'],
            'selected'=>[$fields+['roomId'=>'other']]];
        try {
            $send($header);
            self::fail('Must confirm changes');
        } catch (BadRequestHttpException) {
            self::assertSame($view['revision'], $pictures->view(1,null)['revision']);
        }
        self::assertSame(1, $send($header+['applyChanges'=>true])['imported']);
        $updated = $pictures->view(1,null)+['unitId'=>1];
        self::assertSame([$a], array_column($updated['archive'],'id'));
        self::assertSame($b, $updated['channels']['Airbnb']['main']);
        self::assertSame(3, count($updated['channels']['Airbnb']['order']));
        self::assertSame(7, array_column($updated['active'],'roomId','id')[$c]);
        self::assertSame('New caption', array_column($updated['active'],'caption','id')[$c]);
        self::assertSame('New alt', array_column($updated['active'],'alt','id')[$b]);
    }

    public function testBrandedCoverAndCleanRoomImageAreExportedSeparately(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $service = new PhotoPackage($files, $gallery);
        $pictures = new \App\Service\PropertyPhotos\UnitPictures($files, $gallery);
        $png = static function ($w, $h, $color = 0) {
            $img = imagecreatetruecolor($w, $h);
            imagefill($img, 0, 0, $color);
            ob_start();
            imagepng($img);
            return ob_get_clean();
        };
        foreach (range(1, 7) as $i) {
            $ids[] = $gallery->upload('condo', 9, 3, $png(40+$i, 24), area:'Other');
        }
        $ids = \App\Service\PropertyPhotos\AirbnbPackage::sharedIds($pictures->view(1,9));
        $lead = [$ids[6], ...array_slice($ids, 0, 4)];
        $file = tmpfile();
        $path = stream_get_meta_data($file)['uri'];
        $zip = new ZipArchive();
        $zip->open($path, ZipArchive::OVERWRITE);
        $zip->addFromString('listing.json', json_encode(['format'=>'hausin-listing-v1','unitId'=>1,
            'listing'=>['title'=>'Garden','summary'=>'Test','property'=>'Room','customLink'=>'https://airbnb.com/h/hausin-garden203']]));
        $zip->addFromString('cover/overlay.png', $png(384,1024,0xff0000));
        $zip->addFromString('cover/cover.png', $png(40,24));
        $zip->addFromString('metadata.json', json_encode(['unitId'=>1,'unit'=>'Test','version'=>2,
            'reviewedUnit'=>true,'photos'=>[],'gallery'=>['branded'=>true,'private'=>[],'shared'=>$ids,'firstFive'=>$lead]]));
        $zip->close();
        $send = function ($header) use ($path,$service) {
            $input = fopen('php://memory', 'w+b');
            fwrite($input,json_encode($header)."\n".file_get_contents($path));
            rewind($input);
            return $service->process($input,1,'Test',3,'unit',null,9);
        };
        $preview = $send(['action'=>'preview']);
        self::assertSame('Garden', $preview['listing']['title']);
        $send(['action'=>'import','selected'=>[],'revision'=>$preview['revision'],'digest'=>$preview['digest']]);
        $view = $pictures->view(1,9);
        self::assertSame($ids, $view['channels']['Airbnb']['order']);
        self::assertSame($ids[6], $view['channels']['Airbnb']['main']);
        $view = $pictures->update(1,9,3,['action'=>'cover','channel'=>'Airbnb','ids'=>[$ids[4]],'revision'=>$view['revision']]);
        self::assertSame([$ids[4], ...array_slice($ids,0,4),$ids[5],$ids[6]], \App\Service\PropertyPhotos\AirbnbPackage::ids($view,false));
        $response = (new \App\Service\PropertyPhotos\ListingExport($gallery))->download($view+['unitId'=>1],
            ['format'=>'listing','revision'=>$view['revision'],'coverLayer'=>$preview['gallery']['coverLayer']]);
        ob_start();
        $response->sendContent();
        file_put_contents($path,ob_get_clean());
        self::assertTrue($zip->open($path));
        self::assertSame(9,$zip->numFiles);
        self::assertSame('00 - First 5/01 - Additional photos - Cover.png', $zip->getNameIndex(0));
        self::assertSame('02 - Shared/16 - Additional photos/06 - Additional photos - Clean.png', $zip->getNameIndex(5));
        self::assertSame($gallery->read('condo', 9, $ids[4], 'original')['bytes'], $zip->getFromIndex(5));
        $guide = $zip->getFromName('Airbnb Listing Guide - HausIn.html');
        self::assertSame(5, substr_count($guide, 'class="badge"'));
        foreach (range(0,7) as $i) {
            $name = $zip->getNameIndex($i);
            self::assertStringStartsWith($i < 5 ? "00 - First 5/" : "02 - Shared/16 - Additional photos/", $name);
            self::assertSame($i < 5 ? 2 : 1, substr_count($guide, 'src="'.$name.'"'));
        }
        foreach (range(0,7) as $i) {
            self::assertSame($i ? 0 : 0xff0000,imagecolorat(imagecreatefromstring($zip->getFromIndex($i)),0,0));
        }
        $zip->close();
    }

    public function testGroupedCondoOrder(): void
    {
        $rows = [];
        foreach (['Other','Rooftop Pool','Front Desk','Exterior','Rooftop','Elevator','Rooftop Pool','Rooftop'] as $id=>$area) {
            $rows[] = ['id'=>$id,'division'=>$area,'type'=>'condo','recommendation'=>['order'=>$id+1]];
        }
        self::assertSame([1,6,4,7,3,0,2,5], \App\Service\PropertyPhotos\AirbnbPackage::sharedIds(['active'=>array_reverse($rows)]));
    }

    #[\PHPUnit\Framework\Attributes\TestWith([false])]
    #[\PHPUnit\Framework\Attributes\TestWith([true])]
    public function testInheritedGalleryWithoutNewFiles(bool $archivedCover): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $service = new PhotoPackage($files, $gallery);
        $pictures = new \App\Service\PropertyPhotos\UnitPictures($files, $gallery);
        foreach (range(1, 8) as $i) {
            ob_start();
            imagepng(imagecreatetruecolor(30 + $i, 24));
            $id = $gallery->upload('condo', 9, 3, ob_get_clean(), area: $i === 8 ? null : 'Other');
            $ids[] = $id;
            $files->db->executeStatement('REPLACE INTO photo_guide VALUES (?,?)', [$id, json_encode(['order'=>9-$i])]);
        }
        if ($archivedCover) {
            // A previously selected condo cover remains in the channel after archival.
            ob_start();
            imagepng(imagecreatetruecolor(55, 24));
            $old = $gallery->upload('condo', 9, 3, ob_get_clean(), area: 'Other');
            $pictures->update(1, 9, 3, ['action'=>'airbnbSelection', 'ids'=>[$old, ...$ids],
                'revision'=>$pictures->view(1, 9)['revision']]);
            $gallery->change('condo', 9, 3, $old, ['action'=>'archive']);
        }
        $shared = array_reverse($ids);
        $send = function ($lead) use ($shared, $service) {
            $tmp = tmpfile();
            $path = stream_get_meta_data($tmp)['uri'];
            $zip = new ZipArchive();
            $zip->open($path, ZipArchive::OVERWRITE);
            $zip->addFromString('metadata.json', json_encode(['version'=>2, 'unit'=>'Test', 'unitId'=>1,
                'reviewedUnit'=>true, 'photos'=>[], 'gallery'=>['firstFive'=>$lead,'private'=>[],'shared'=>$shared]]));
            $zip->close();
            $header = ['action'=>'preview'];
            foreach (['preview','import'] as $action) {
                $input = fopen('php://memory', 'w+b');
                fwrite($input, json_encode($header)."\n".file_get_contents($path));
                rewind($input);
                $result = $service->process($input, 1, 'Test', 3, 'unit', null, 9);
                $header = ['action'=>'import','selected'=>[]] + $result;
            }
        };
        $lead = array_slice($ids, 0, 5);
        $send($lead);
        $channel = $pictures->view(1, 9)['channels']['Airbnb'];
        self::assertSame([...$lead, $ids[7], $ids[6], $ids[5]], $channel['order']);
        self::assertSame($lead[0], $channel['main']);
        // MySQL enforces unique channel positions, unlike the temporary workspace.
        $positions = $files->db->fetchAllKeyValue("SELECT file_id, position FROM picture_channels
            WHERE unit_id=1 AND channel='Airbnb' ORDER BY position");
        $expected = $channel['order'];
        if ($archivedCover) $expected[] = $old;
        self::assertSame(array_flip($expected), $positions);
        self::assertSame($shared, $pictures->view(2, 9)['channels']['Airbnb']['order']);
        $this->expectException(BadRequestHttpException::class);
        $send([str_repeat('f',32), ...array_slice($lead, 1)]);
    }

    public function testInvalidPackagesCannotWritePhotos(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $service = new PhotoPackage($files, $gallery);
        $row = ['original'=>'originals/a.png', 'enhanced'=>'enhanced/a.png',
            'caption'=>'A', 'captionEs'=>'B', 'alt'=>'C', 'altEs'=>'D'];
        $manifest = ['unit'=>'Suite', 'version'=>1, 'photos'=>[$row]];
        foreach ([
            [['unit'=>'Other'], 'different unit'],
            [['unitId'=>2], 'different unit'],
            [['version'=>3], 'version 1 or 2'],
            [['version'=>2], 'originalFilename'],
            [['version'=>2, 'photos'=>[['originalFilename'=>'../a.png'] + $row]], 'originalFilename'],
            [['version'=>2, 'photos'=>[['originalFilename'=>'a.png'] + $row]], 'unlisted'],
            [['photos'=>[['altEs'=>''] + $row]], 'altEs'],
            [['photos'=>[['original'=>'originals/../a.png'] + $row]], 'original path'],
            [['photos'=>[['enhanced'=>'enhanced/missing.png'] + $row]], 'enhanced path'],
            [['photos'=>[array_diff_key($row, ['captionEs'=>1, 'altEs'=>1])]], 'valid JPEG'],
            [[], 'valid JPEG'],
        ] as [$patch, $reason]) {
            $tmp = tmpfile();
            $path = stream_get_meta_data($tmp)['uri'];
            $zip = new ZipArchive();
            self::assertTrue($zip->open($path, ZipArchive::OVERWRITE));
            $zip->addFromString('metadata.json', json_encode($patch + $manifest));
            $zip->addFromString('originals/a.png', 'bad image');
            $zip->addFromString('enhanced/a.png', 'bad image');
            $zip->close();
            $stream = fopen('php://memory', 'w+b');
            fwrite($stream, '{"action":"preview"}'."\n".file_get_contents($path));
            fclose($tmp);
            rewind($stream);
            try {
                $service->process($stream, 1, 'Suite', 3);
                self::fail('Accepted invalid package');
            } catch (BadRequestHttpException $error) {
                self::assertStringContainsString($reason, $error->getMessage());
            } finally {
                fclose($stream);
            }
        }
        self::assertSame([], $gallery->photos('unit', 1));
    }
}

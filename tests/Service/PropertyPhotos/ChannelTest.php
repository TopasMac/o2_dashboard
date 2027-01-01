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
    public function testOptionalCondoPhotoMetadataNeedsNoAreaRecord(): void
    {
        $files = new PrivateFiles(':memory:');
        $mapping = new \App\Service\Storage\MediaMapping($files->db);
        foreach (['Elevator', 'Security', 'Front Desk', 'Exterior'] as $name) {
            $photo = ['id'=>'example', 'owner_type'=>'condo', 'owner_id'=>1, 'division'=>$name,
                'archived'=>$name === 'Exterior', 'creator'=>1, 'created'=>'2026-01-01', 'filename'=>'example.png'];
            $row = $mapping->assetRow($photo, [], 'test', 'hash');
            self::assertNull($row['area_id']);
            self::assertSame($name, $row['division']);
        }
    }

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
            'areas'=>[], 'sharedAreas'=>[['key'=>'Rooftop Pool','description'=>'Swim upstairs'],
                ['key'=>'Gym','description'=>'Exercise indoors']], 'active'=>[]];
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
        foreach (['brief','listing','rooms'] as $mode) {
            $response = $export->download($view, ['revision'=>'v','format'=>$mode,'ids'=>[$d],'coverLayer'=>$mode === 'rooms' ? 'ignored' : null,'facts'=>$facts + ['access_code'=>'private']]);
            ob_start();
            $response->sendContent();
            $file = tmpfile();
            fwrite($file, ob_get_clean());
            $zip = new \ZipArchive();
            self::assertTrue($zip->open(stream_get_meta_data($file)['uri']));
            if ($mode === 'brief') {
                $manifest = json_decode($zip->getFromName('brief.json'), true, flags: JSON_THROW_ON_ERROR);
                self::assertSame($facts, $manifest['facts']);
                self::assertSame('Swim upstairs', $manifest['photos'][2]['caption']);
                self::assertSame(['Other','Bedroom 2','Rooftop Pool','Gym'], array_column($manifest['photos'], 'area'));
                foreach ($manifest['photos'] as $photo) self::assertNotFalse($zip->getFromName($photo['file']));
            } elseif ($mode === 'rooms') {
                self::assertSame(2, $zip->numFiles);
                self::assertSame($bytes, $zip->getFromName('Condo/13 - Rooftop pool/rooftop_pool_01.png'));
                self::assertSame($bytes, $zip->getFromName('Unit/16 - Additional photos/other_01.png'));
            } else {
                self::assertSame(3, $zip->numFiles);
                self::assertSame(1, substr_count($zip->getFromName('Airbnb Listing Guide - HausIn.html'), 'Swim upstairs'));
                self::assertSame('00 - First 5/01 - Rooftop pool - Cover.png', $zip->getNameIndex(0));
                self::assertSame($bytes, $zip->getFromName('00 - First 5/02 - Additional photos.png'));
                self::assertStringNotContainsString('<script>bad()', $zip->getFromName('Airbnb Listing Guide - HausIn.html'));
            }
            $zip->close();
            fclose($file);
        }
    }

    public function testLibraryIncludesUnitArchiveAndOnlyActiveCondoPhotos(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $pictures = new UnitPictures($files, $gallery);
        $expected = [];
        foreach ([
            ['unit', 'Bedroom 1', 'Unit/04 - Bedroom 1/bedroom1_01.png'],
            ['unit', 'Bathroom', 'Unit/05 - Full bathroom/WC_01.png'],
            ['unit', 'Bathroom', 'Unit/05 - Full bathroom/WC_02.png'],
            ['unit', 'Bathroom', 'Unit/Archived/WC_01.png'],
            ['unit', 'Bathroom', 'Unit/Archived/WC_02.png'],
            ['unit', '', 'Unit/15 - Unassigned/unassigned_01.png'],
            ['condo', 'Pool', 'Condo/13 - Pool/pool_01.png'],
            ['condo', 'Pool', null],
        ] as $i=>[$type, $room, $entry]) {
            ob_start();
            imagepng(imagecreatetruecolor(30 + $i, 24));
            $bytes = ob_get_clean();
            $owner = $type === 'unit' ? 1 : 9;
            $id = $gallery->upload($type, $owner, 1, $bytes);
            $files->db->update('photos', ['division'=>$room], ['id'=>$id]);
            if (!$entry || str_contains($entry, '/Archived/')) {
                $gallery->change($type, $owner, 1, $id, ['action'=>'archive']);
            }
            if ($entry) $expected[$entry] = $bytes;
        }
        $view = $pictures->view(1, 9);
        $response = (new ListingExport($gallery))->download($view, [
            'format'=>'library', 'revision'=>$view['revision'], 'coverLayer'=>'ignored', 'ids'=>[$id],
        ]);
        ob_start();
        $response->sendContent();
        $file = tmpfile();
        fwrite($file, ob_get_clean());
        $zip = new \ZipArchive();
        self::assertTrue($zip->open(stream_get_meta_data($file)['uri']));
        self::assertSame(count($expected), $zip->numFiles);
        foreach ($expected as $name=>$bytes) self::assertSame($bytes, $zip->getFromName($name), $name);
        $zip->close();
    }

    public function testPendingUsesFullRoomNumbersAndOmitsCompletedFirstFive(): void
    {
        $gallery = new Gallery(new PrivateFiles(':memory:'));
        $view = ['revision'=>'v', 'active'=>[], 'areas'=>[], 'sharedAreas'=>[]];
        $checks = ['photos:ready'=>true];
        foreach (['Bedroom','Bathroom','Kitchenette','Bathroom','Balcony','Bathroom'] as $i=>$room) {
            ob_start();
            imagepng(imagecreatetruecolor(20+$i, 30));
            $bytes = ob_get_clean();
            $id = $gallery->upload('unit', 1, 7, $bytes);
            $view['active'][] = ['id'=>$id, 'type'=>'unit', 'owner'=>1, 'division'=>$room,
                'roomId'=>$room, 'hasEnhanced'=>false];
            if ($i < 5) $checks['photo:'.$id.':0'] = true;
        }
        $order = array_column($view['active'], 'id');
        $view['channels']['Airbnb'] = ['order'=>$order, 'main'=>$order[0]];
        $response = (new ListingExport($gallery))->download($view, ['revision'=>'v','format'=>'pending'], $checks);
        ob_start();
        $response->sendContent();
        $file = tmpfile();
        fwrite($file, ob_get_clean());
        fflush($file);
        $zip = new \ZipArchive();
        self::assertTrue($zip->open(stream_get_meta_data($file)['uri']));
        self::assertSame(1, $zip->numFiles);
        self::assertSame($bytes, $zip->getFromName('Unit/05 - Full bathroom/WC_03.png'));
        $zip->close();
    }

    public function testSharedPoolsKeepSeparateFoldersAndGuideDescriptions(): void
    {
        $gallery = new Gallery(new PrivateFiles(':memory:'));
        $view = ['unitId'=>1, 'revision'=>'v', 'areas'=>[], 'active'=>[], 'sharedAreas'=>[
            ['key'=>'Pool', 'description'=>'Courtyard waterfall'],
            ['key'=>'Rooftop Pool', 'description'=>'Treetop views'],
        ]];
        foreach (['Other','Gym','Rooftop Pool','Rooftop','Pool','Rooftop Pool','Pool'] as $i=>$area) {
            ob_start();
            imagepng(imagecreatetruecolor(20+$i, 30));
            $id = $gallery->upload('condo', 2, 7, ob_get_clean(), area: $area);
            $view['active'][] = ['id'=>$id, 'type'=>'condo', 'owner'=>2, 'division'=>$area,
                'hasEnhanced'=>false, 'alt'=>'Scene '.$i, 'caption'=>'Fallback'];
        }
        $order = array_column($view['active'], 'id');
        $view['channels']['Airbnb'] = ['order'=>$order, 'main'=>$order[0]];
        $export = new ListingExport($gallery);
        foreach (['photos','pending','guide','listing'] as $format) {
            $checks = $format === 'pending' ? ['photo:'.$order[2].':0'=>true] : [];
            $response = $export->download($view, ['revision'=>'v','format'=>$format], $checks);
            ob_start();
            $response->sendContent();
            $html = ob_get_clean();
            if ($format !== 'guide') {
                $file = tmpfile();
                fwrite($file, $html);
                fflush($file);
                $zip = new \ZipArchive();
                self::assertTrue($zip->open(stream_get_meta_data($file)['uri']));
                if ($format === 'pending') {
                    self::assertSame(6, $zip->numFiles);
                    self::assertFalse($zip->locateName('00 - First 5/03 - Rooftop pool.png'));
                    self::assertNotFalse($zip->locateName('00 - First 5/05 - Pool.png'));
                    self::assertNotFalse($zip->locateName('Shared/13 - Rooftop pool/rooftop_pool_02.png'));
                    self::assertNotFalse($zip->locateName('Shared/13 - Pool/pool_02.png'));
                } else {
                    self::assertNotFalse($zip->locateName('02 - Shared/13 - Pool/07 - Pool.png'));
                    self::assertNotFalse($zip->locateName('02 - Shared/13 - Rooftop pool/06 - Rooftop pool.png'));
                    self::assertNotFalse($zip->locateName('00 - First 5/03 - Rooftop pool.png'));
                    self::assertNotFalse($zip->locateName('00 - First 5/05 - Pool.png'));
                }
                if ($format === 'listing') $html = $zip->getFromName('Airbnb Listing Guide - HausIn.html');
                $zip->close();
                fclose($file);
                if ($format !== 'listing') continue;
            }
            foreach (['Pool'=>'Courtyard waterfall', 'Rooftop pool'=>'Treetop views'] as $room=>$text) {
                self::assertSame(1, preg_match('~<h3>'.$room.'</h3>(.*?)</section>~s', $html, $card));
                self::assertStringContainsString('Upload 1 from 02 - Shared/13 - '.$room, $card[1]);
                self::assertSame(2, substr_count($card[1], '<article>'));
                self::assertSame(1, substr_count($card[1], $text));
                self::assertSame(1, substr_count($html, $text));
            }
        }
    }

    public function testAirbnbTourOrder(): void
    {
        $areas = ['Living Room','Kitchen','Kitchenette','Dining Room','Bedroom 2','Bedroom 10','Bathroom 1',
            'Working Area','Balcony','Terrace','Rooftop','Garage','Laundry Room','Gym',
            'Exterior','Rooftop Pool','Jacuzzi','Game Room','Other'];
        $folders = array_map(static fn ($area) => \App\Service\PropertyPhotos\AirbnbPackage::roomFolder(
            \App\Service\PropertyPhotos\AirbnbPackage::name($area)), $areas);
        self::assertSame('02 - Kitchenette', $folders[2]);
        $sorted = array_reverse($folders);
        usort($sorted, 'strnatcasecmp');
        self::assertSame($folders, $sorted);
    }

    #[\PHPUnit\Framework\Attributes\TestWith(['Elevator'])]
    #[\PHPUnit\Framework\Attributes\TestWith(['Security'])]
    #[\PHPUnit\Framework\Attributes\TestWith(['Front Desk'])]
    public function testLegacyAmenityKeepsIndividualCopyAndAllocationOnDisk(string $amenity): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        ob_start();
        imagepng(imagecreatetruecolor(21, 30));
        $id = $gallery->upload('condo', 2, 1, ob_get_clean());
        $files->db->update('photos', ['division'=>$amenity,'caption'=>'Lobby elevator','alt'=>'Steel doors'], ['id'=>$id]);
        $files->db->insert('area_descriptions', ['owner_type'=>'condo','owner_id'=>2,'area_key'=>$amenity,'description'=>'Legacy','description_es'=>'']);
        self::assertSame('Other', $gallery->photos('condo', 2)[0]['division']);
        $view = (new UnitPictures($files, $gallery))->view(1, 2);
        self::assertNotContains($amenity, array_column($view['sharedAreas'], 'key'));
        self::assertSame('Other', $view['active'][0]['division']);
        self::assertSame('Lobby elevator', $view['active'][0]['caption']);
        self::assertSame('Steel doors', $view['active'][0]['alt']);
        self::assertSame($amenity, $files->db->fetchOne('SELECT division FROM photos WHERE id=?', [$id]));
        self::assertSame($amenity, $gallery->photos('condo', 2)[0]['tag']);
        $edit = ['action'=>'edit','division'=>'Other','caption'=>'Lobby','alt'=>'Doors','labels'=>[]];
        $gallery->change('condo',2,1,$id,$edit+['tag'=>'Security']);
        self::assertSame('Security', $gallery->photos('condo', 2)[0]['tag']);
        self::assertSame('Other', $gallery->photos('condo', 2)[0]['division']);
        $gallery->change('condo',2,1,$id,$edit+['tag'=>'']);
        self::assertNull($gallery->photos('condo', 2)[0]['tag']);
    }

    public function testStudioSleepingAreaHasItsOwnGuideAndPhotoFolder(): void
    {
        $gallery = new Gallery(new PrivateFiles(':memory:'));
        $view = ['unitId'=>1, 'revision'=>'v', 'areas'=>[], 'sharedAreas'=>[], 'active'=>[]];
        foreach (['Other','Kitchenette','Bathroom','Balcony','Dining Area','Sleeping Area'] as $i=>$division) {
            ob_start();
            imagepng(imagecreatetruecolor(20+$i, 30));
            $id = $gallery->upload('unit', 1, 7, ob_get_clean());
            $view['active'][] = ['id'=>$id,'type'=>'unit','owner'=>1,'division'=>$division,
                'roomId'=>$division,'hasEnhanced'=>false,'alt'=>'Scene '.$i,'caption'=>'Caption '.$i];
        }
        $order = array_column($view['active'], 'id');
        $view['channels']['Airbnb'] = ['order'=>$order,'main'=>$order[0]];
        $export = new ListingExport($gallery);
        foreach (['photos','guide'] as $format) {
            $response = $export->download($view, ['revision'=>'v','format'=>$format]);
            ob_start();
            $response->sendContent();
            $output = ob_get_clean();
            if ($format === 'guide') {
                preg_match_all('~<h3>([^<]+)</h3>~', $output, $headings);
                self::assertSame(['Kitchenette','Dining area','Sleeping area','Full bathroom','Balcony','Additional photos'], $headings[1]);
                continue;
            }
            $file = tmpfile();
            fwrite($file, $output);
            fflush($file);
            $zip = new \ZipArchive();
            self::assertTrue($zip->open(stream_get_meta_data($file)['uri']));
            self::assertSame('01 - Unit/04 - Sleeping area/06 - Sleeping area.png', $zip->getNameIndex(5));
            $zip->close();
            fclose($file);
        }
    }

    public function testMixedRoomFoldersKeepGlobalPositionsAndFirstBatchReferences(): void
    {
        $gallery = new Gallery(new PrivateFiles(':memory:'));
        $view = ['unitId'=>1, 'revision'=>'v', 'areas'=>[], 'sharedAreas'=>[], 'active'=>[]];
        foreach (['Bedroom 1','Kitchen','Other','Bedroom 2','Bathroom','Bedroom 2','Kitchen','Elevator'] as $i=>$division) {
            $type = $i === 7 ? 'condo' : 'unit';
            ob_start();
            imagepng(imagecreatetruecolor(20+$i, 30));
            $id = $gallery->upload($type, 1, 7, ob_get_clean());
            $view['active'][] = ['id'=>$id,'type'=>$type,'owner'=>1,'division'=>$division,
                'roomId'=>$division,'hasEnhanced'=>false,'alt'=>'Scene '.$i,'caption'=>'Caption '.$i];
        }
        $order = array_column($view['active'], 'id');
        $view['channels']['Airbnb'] = ['order'=>$order,'main'=>$order[0]];
        $response = (new ListingExport($gallery))->download($view, ['revision'=>'v','format'=>'listing']);
        ob_start();
        $response->sendContent();
        $file = tmpfile();
        fwrite($file, ob_get_clean());
        $zip = new \ZipArchive();
        self::assertTrue($zip->open(stream_get_meta_data($file)['uri']));
        self::assertSame(9, $zip->numFiles);
        self::assertSame('01 - Unit/02 - Full kitchen/07 - Full kitchen.png', $zip->getNameIndex(5));
        self::assertSame('01 - Unit/04 - Bedroom 2/06 - Bedroom 2.png', $zip->getNameIndex(6));
        self::assertSame('02 - Shared/16 - Additional photos/08 - Additional photos.png', $zip->getNameIndex(7));
        $guide = $zip->getFromName('Airbnb Listing Guide - HausIn.html');
        preg_match_all('~<h3>([^<]+)</h3>~', $guide, $headings);
        self::assertSame(['Full kitchen','Bedroom 1','Bedroom 2','Full bathroom','Additional photos','Additional photos'], $headings[1]);
        self::assertStringContainsString('<title>Airbnb Listing Guide - HausIn</title>', $guide);
        self::assertSame(8, substr_count($guide, 'data-photo="'));
        self::assertSame(8, substr_count($guide, '<article>'));
        self::assertSame(2, substr_count($guide, '<div class="photo-pairs">'));
        self::assertSame(5, substr_count($guide, '<label data-first-upload>'));
        self::assertSame(8, substr_count($guide, '<footer>'));
        self::assertSame(8, substr_count($guide, 'data-optional>Visual description'));
        foreach (['Unit', 'Shared'] as $heading) {
            self::assertStringContainsString('<details name="photo-group"><summary>'.$heading.'</summary>', $guide);
        }
        self::assertSame(8, substr_count($guide, 'aria-label="Copy Visual description"'));
        self::assertSame(8, substr_count($guide, 'type="checkbox">Uploaded'));
        self::assertStringNotContainsString('>Copy</button>', $guide);
        self::assertStringContainsString('Upload 1 from 01 - Unit/04 - Bedroom 2', $guide);
        self::assertStringContainsString('All included in First 5', $guide);
        $export = new ListingExport($gallery);
        $standalone = $export->download($view, ['revision'=>'v','format'=>'guide']);
        ob_start();
        $standalone->sendContent();
        $html = ob_get_clean();
        self::assertSame(13, substr_count($html, 'src="data:image/'));
        self::assertStringContainsString('07 - Full kitchen.png', $html);
        self::assertStringContainsString('<!--listing-tabs-->', $html);
        $images = $export->download($view, ['revision'=>'v','format'=>'photos']);
        ob_start();
        $images->sendContent();
        $photoFile = tmpfile();
        fwrite($photoFile, ob_get_clean());
        $only = new \ZipArchive();
        self::assertTrue($only->open(stream_get_meta_data($photoFile)['uri']));
        self::assertSame(8, $only->numFiles);
        foreach (range(0, 7) as $i) self::assertSame($zip->getNameIndex($i), $only->getNameIndex($i));
        $only->close();
        fclose($photoFile);
        $zip->close();
        fclose($file);
    }

    public function testSingleBrandedRoomPhotoHasOneFeaturedImageAndOneCleanRoomImage(): void
    {
        $gallery = new Gallery(new PrivateFiles(':memory:'));
        $png = static function ($width, $height) {
            ob_start();
            imagepng(imagecreatetruecolor($width, $height));
            return ob_get_clean();
        };
        $original = $png(128, 96);
        $id = $gallery->upload('unit', 1, 7, $original);
        $view = ['unitId'=>1, 'revision'=>'v', 'areas'=>[], 'sharedAreas'=>[],
            'channels'=>['Airbnb'=>['order'=>[$id], 'main'=>$id]],
            'active'=>[['id'=>$id, 'type'=>'unit', 'owner'=>1, 'division'=>'Living Room',
                'roomId'=>1, 'hasEnhanced'=>false, 'caption'=>'Sofa', 'alt'=>'A blue sofa']]];
        $export = new ListingExport($gallery);
        $input = ['revision'=>'v', 'coverLayer'=>base64_encode($png(384, 1024))];
        $response = $export->download($view, $input + ['format'=>'photos']);
        ob_start();
        $response->sendContent();
        $file = tmpfile();
        fwrite($file, ob_get_clean());
        $zip = new \ZipArchive();
        self::assertTrue($zip->open(stream_get_meta_data($file)['uri']));
        self::assertSame(2, $zip->numFiles);
        self::assertSame('00 - First 5/01 - Additional photos - Cover.png', $zip->getNameIndex(0));
        self::assertSame($original, $zip->getFromName('01 - Unit/01 - Living room/02 - Living room - Clean.png'));
        $zip->close();
        fclose($file);
        foreach (['cover'=>'Unit/01 - Living room/living_room_01.png',
                  'photo'=>'00 - First 5/01 - Additional photos - Cover.png'] as $uploaded=>$remaining) {
            $response = $export->download($view, $input + ['format'=>'pending'],
                ['photos:ready'=>true, $uploaded.':'.$id.':0'=>true]);
            ob_start();
            $response->sendContent();
            $file = tmpfile();
            fwrite($file, ob_get_clean());
            fflush($file);
            self::assertTrue($zip->open(stream_get_meta_data($file)['uri']));
            self::assertSame(1, $zip->numFiles);
            self::assertSame($remaining, $zip->getNameIndex(0));
            $zip->close();
            fclose($file);
        }
        $response = $export->download($view, $input + ['format'=>'guide']);
        ob_start();
        $response->sendContent();
        $html = ob_get_clean();
        self::assertSame(1, substr_count($html, '<figure>'));
        self::assertStringContainsString('Upload 1 from 01 - Unit/01 - Living room', $html);
        self::assertSame(1, substr_count($html, '<label data-first-upload>'));
        self::assertMatchesRegularExpression('~<h3>Living room</h3><p>Upload 1 from 01 - Unit/01 - Living room</p>~', $html);
        self::assertStringNotContainsString('data-first-upload', explode('</section>', explode('<h3>Living room', $html)[1])[0]);
        self::assertStringContainsString('Cover · Unit<br>Additional photos', $html);
        self::assertStringContainsString('Branded version included in First 5', $html);
        self::assertStringContainsString('02 - Living room - Clean.png', $html);
        self::assertMatchesRegularExpression('~Visual description</strong>.*?A blue sofa</p><footer>~s', $html);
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
        self::assertSame([$b], $empty['channels']['Airbnb']['order']);
        self::assertSame([$b], $pictures->view(2, 9)['channels']['Airbnb']['order']);
        $this->expectException(ConflictHttpException::class);
        $save(1, [$a], $next['revision']);
    }

    public function testInternalThumbnailFollowsPrivateCoverUntilExplicitlyChosen(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $pictures = new UnitPictures($files, $gallery);
        $upload = function ($width) use ($gallery) {
            ob_start();
            imagepng(imagecreatetruecolor($width, 30));
            return $gallery->upload('unit', 1, 7, ob_get_clean());
        };
        $a = $upload(20);
        $b = $upload(25);
        $view = $pictures->view(1, null);
        $apply = function ($action, $ids, $channel = 'Internal') use ($pictures, &$view) {
            $view = $pictures->update(1, null, 7, compact('action', 'ids') + ($channel === 'Internal' ? [] : compact('channel')) + ['revision'=>$view['revision']]);
        };
        self::assertSame($a, $view['channels']['Internal']['main']);
        $apply('airbnbSelection', [$b, $a]);
        self::assertSame($b, $view['channels']['Internal']['main']);
        $apply('order', [$b, $a]);
        $apply('cover', [$a], 'Airbnb');
        self::assertSame($a, $view['channels']['Internal']['main']);
        self::assertFalse($view['thumbnailSelected']);
        $apply('cover', [$a]);
        $apply('cover', [$b], 'Airbnb');
        self::assertTrue($view['thumbnailSelected']);
        self::assertSame($a, $view['channels']['Internal']['main']);
        $apply('archive', [$a]);
        self::assertSame($b, $view['channels']['Internal']['main']);
        self::assertFalse($view['thumbnailSelected']);
        $apply('archive', [$b]);
        self::assertNull($view['channels']['Internal']['main']);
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
        self::assertSame([$b], $other['channels']['Airbnb']['order']);
        self::assertSame([$b], $other['channels']['Internal']['order']);
        self::assertSame([$a], $pictures->view(1, 10)['channels']['Airbnb']['order']);
        try {
            $apply(['action'=>'bulk','ids'=>[$b],'remove'=>['Airbnb']]);
            self::fail('Shared selection removed');
        } catch (BadRequestHttpException) {
            self::assertSame($b, $view['channels']['Airbnb']['main']);
        }
        self::assertSame([$a,$b], $view['channels']['HausIn']['order']);
        $apply(['action'=>'archive','ids'=>[$a]]);
        self::assertSame($b, $view['channels']['Airbnb']['main']);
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

    public function testUnassignedCondoPhotosInheritAsAdditionalPhotosOnlyOnAirbnb(): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $pictures = new UnitPictures($files, $gallery);
        ob_start();
        imagepng(imagecreatetruecolor(24, 24));
        $image = ob_get_clean();
        $unit = $gallery->upload('unit', 1, 1, $image);
        $shared = $gallery->upload('condo', 8, 1, $image);
        self::assertSame('Other', $pictures->view(1, 8)['active'][1]['division']);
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
        self::assertSame($shared, $view['channels']['Airbnb']['main']);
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

<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Controller\Api\PropertyPhotosController;
use App\Service\PropertyPhotos\Gallery;
use App\Service\Storage\PrivateFiles;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

final class GalleryTest extends TestCase
{
    private Gallery $gallery;
    private string $image;

    protected function setUp(): void
    {
        $this->gallery = new Gallery(new PrivateFiles(':memory:'));
        ob_start();
        imagepng(imagecreatetruecolor(100, 60));
        $this->image = ob_get_clean();
    }

    public function testEnglishEditsPreserveTranslations(): void
    {
        foreach (['unit', 'condo'] as $type) {
            $id = $this->gallery->upload($type, 1, 2, $this->image);
            $fields = ['action'=>'edit', 'labels'=>[], 'division'=>'', 'caption'=>'Sky', 'alt'=>'Blue sky'];
            $this->gallery->change($type, 1, 2, $id, $fields + ['captionEs'=>'Cielo', 'altEs'=>'Cielo azul']);
            $this->gallery->change($type, 1, 2, $id, ['caption'=>'View'] + $fields);
            $photo = $this->gallery->photos($type, 1)[0];
            self::assertSame('View', $photo['caption']);
            self::assertSame('Cielo', $photo['captionEs']);
            self::assertSame('Cielo azul', $photo['altEs']);
        }
        $this->gallery->saveArea('condo', 1, ['key'=>'Gym', 'description'=>'Gym', 'descriptionEs'=>'Gimnasio']);
        $this->gallery->saveArea('condo', 1, ['key'=>'Gym', 'description'=>'Fitness room']);
        $areas = array_column($this->gallery->areas('condo', 1), null, 'key');
        self::assertSame('Gimnasio', $areas['Gym']['descriptionEs']);
        self::assertSame('Fitness room', $areas['Gym']['description']);
    }

    public function testAccessBoundary(): void
    {
        $controller = new \ReflectionClass(PropertyPhotosController::class);
        self::assertSame('ROLE_ADMIN', $controller->getAttributes(IsGranted::class)[0]->newInstance()->attribute);
        self::assertSame("service('property_dashboard').enabled()", $controller->getAttributes(Route::class)[0]->newInstance()->getCondition());
        foreach ([['dev','0','',true],['prod','0','db',false],['prod','1','owners2_dev',false],
            ['prod','1','',false],['test','1','db',false],['prod','1','db',true]] as [$env,$flag,$name,$enabled]) {
            self::assertSame($enabled,(new \App\Service\Storage\PropertyDashboard($env,$flag,$name))->enabled());
        }
    }

    public function testPrivateUploadEditOrderAndArchive(): void
    {
        $g = $this->gallery;
        $a = $g->upload('unit', 1, 7, $this->image);
        self::assertSame($a, $g->upload('unit', 1, 7, $this->image));
        self::assertSame([], $g->photos('condo', 1));
        self::assertSame([], $g->photos('unit', 2));
        $photo = $g->photos('unit', 1)[0];
        self::assertSame([], $photo['labels']);
        self::assertTrue($photo['cover']);
        self::assertSame($this->image, $g->read('unit', 1, $a, 'original')['bytes']);
        self::assertSame('image/webp', getimagesizefromstring($g->read('unit', 1, $a, 'thumbnail')['bytes'])['mime']);
        $g->change('unit', 1, 7, $a, ['action'=>'edit','labels'=>['Airbnb','HausIn'],'division'=>'Main Bedroom','alt'=>'Blue bed','caption'=>'Suite']);
        $edited = $g->photos('unit', 1)[0];
        self::assertSame(['Airbnb','HausIn'], $edited['labels']);
        self::assertSame('Blue bed', $edited['alt']);
        self::assertSame('', $edited['division'], 'Unconfigured free text cannot create a room.');
        ob_start();
        imagejpeg(imagecreatetruecolor(80, 80));
        $b = $g->upload('unit', 1, 7, ob_get_clean());
        $g->change('unit', 1, 7, $b, ['action'=>'earlier']);
        self::assertSame([$b,$a], array_column($g->photos('unit', 1), 'id'));
        $g->change('unit', 1, 7, $b, ['action'=>'cover']);
        self::assertSame([true,false], array_column($g->photos('unit', 1), 'cover'));
        $g->change('unit', 1, 7, $b, ['action'=>'archive']);
        self::assertTrue($g->photos('unit', 1)[0]['cover']);
        self::assertCount(1, $g->photos('unit', 1, true));
        $g->change('unit', 1, 7, $b, ['action'=>'restore']);
        self::assertCount(2, $g->photos('unit', 1));
        $this->expectException(NotFoundHttpException::class);
        $g->read('condo', 1, $a, 'original');
    }

    public function testReopenLocalLibraryAndRejectDamagedBytes(): void
    {
        $directory = sys_get_temp_dir().'/photos-'.bin2hex(random_bytes(10));
        try {
            $gallery = new Gallery(new PrivateFiles($directory));
            $id = $gallery->upload('condo', 5, 2, $this->image);
            unset($gallery);
            $files = new PrivateFiles($directory);
            $gallery = new Gallery($files);
            self::assertSame($this->image, $gallery->read('condo', 5, $id, 'original')['bytes']);
            self::assertSame(1, (int) $files->db->fetchOne('SELECT COUNT(*) FROM file_events'));
            $files->db->update('objects', ['bytes'=>'damaged'], ['file_id'=>$id,'variant'=>'original']);
            $this->expectException(\RuntimeException::class);
            $this->expectExceptionMessage('integrity check failed');
            $gallery->read('condo', 5, $id, 'original');
        } finally {
            unset($files, $gallery);
            if (is_file($directory.'/library.sqlite')) {
                unlink($directory.'/library.sqlite');
            }
            if (is_dir($directory)) {
                rmdir($directory);
            }
        }
    }

    public function testArchivedPhotoRemainsPrivateAndRecoverable(): void
    {
        $id = $this->gallery->upload('condo', 2, 1, $this->image);
        $this->gallery->change('condo', 2, 1, $id, ['action'=>'archive']);
        self::assertSame([], $this->gallery->photos('condo', 2));
        self::assertSame($id, $this->gallery->photos('condo', 2, true)[0]['id']);
        $this->expectException(BadRequestHttpException::class);
        $this->gallery->upload('condo', 2, 1, $this->image);
    }

    public function testInvalidUpload(): void
    {
        $this->expectException(BadRequestHttpException::class);
        $this->gallery->upload('unit', 1, 7, '<svg/>');
    }

    public function testNoPublication(): void
    {
        $id = $this->gallery->upload('condo', 1, 7, $this->image);
        $this->expectException(BadRequestHttpException::class);
        $this->gallery->change('condo', 1, 7, $id, ['action'=>'publish']);
    }
}

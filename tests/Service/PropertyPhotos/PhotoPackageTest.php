<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Service\PropertyPhotos\{Gallery, PhotoPackage};
use App\Service\Storage\PrivateFiles;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use ZipArchive;

final class PhotoPackageTest extends TestCase
{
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

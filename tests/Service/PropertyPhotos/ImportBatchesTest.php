<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Service\PropertyPhotos\{Gallery, ImportBatches, PhotoPackage, SharedGallery, UnitPictures, ListingGuideProgress};
use App\Service\Storage\PrivateFiles;
use Doctrine\ORM\{EntityManager, ORMSetup};
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use ZipArchive;

final class ImportBatchesTest extends TestCase
{
    private string $root;

    protected function setUp(): void
    {
        $this->root = sys_get_temp_dir().'/photo-batch-'.bin2hex(random_bytes(12));
        mkdir($this->root, 0700);
    }

    protected function tearDown(): void
    {
        foreach (glob($this->root.'/*') as $file) unlink($file);
        rmdir($this->root);
    }

    public function testReviewedUnit(): void { $this->exercise('unit'); }
    public function testReviewedCondo(): void { $this->exercise('condo'); }

    private function exercise(string $type): void
    {
        $files = new PrivateFiles(':memory:');
        $gallery = new Gallery($files);
        $service = new PhotoPackage($files, $gallery, new ImportBatches($this->root));
        $pictures = new UnitPictures($files, $gallery);
        $config = ORMSetup::createAttributeMetadataConfiguration([], true);
        $config->setNamingStrategy(new \Doctrine\ORM\Mapping\UnderscoreNamingStrategy());
        $em = new EntityManager($files->db, $config);
        $files->db->executeStatement('CREATE TABLE unit (id INTEGER, unit_name TEXT, condo_id INTEGER)');
        $shared = new SharedGallery($files, $gallery, $pictures, $em, new ListingGuideProgress($files->db));
        $actor = 12;
        $send = function ($bytes, $header) use ($service, $type, $actor, $shared) {
            $input = fopen('php://memory', 'w+b');
            fwrite($input, json_encode($header)."\n".$bytes);
            rewind($input);
            return $service->process($input, 1, 'Test', $actor, $type, $type === 'condo' ? $shared : null);
        };
        $unit = $type === 'unit';
        foreach ([1,2] as $number) {
            ob_start();
            imagepng(imagecreatetruecolor(30+$number, 24));
            $images[$number] = ob_get_clean();
            $refs[] = 'new:'.hash('sha256', $images[$number]);
        }
        foreach ($images as $number=>$image) {
            $tmp = tmpfile();
            $path = stream_get_meta_data($tmp)['uri'];
            $zip = new ZipArchive();
            self::assertTrue($zip->open($path, ZipArchive::OVERWRITE));
            $zip->addFromString('enhanced/a.png', $image);
            $text = ['caption'=>'Chair', 'alt'=>'Blue chair'];
            $row = $text + ['originalFilename'=>"$number.png", 'room'=>'Other', 'enhanced'=>'enhanced/a.png']
                + ($unit ? ['disposition'=>'airbnb'] : ['recommendation'=>['decision'=>'use','order'=>$number,'reason'=>'Clear']]);
            $selected[] = $text + ($unit ? ['roomId'=>'other','disposition'=>'airbnb'] : ['division'=>'Other']);
            $metadata = [$type=>'Test', $type.'Id'=>1, 'version'=>2, 'photos'=>[$row], 'batch'=>['number'=>$number,'total'=>2]]
                + ($unit ? ['reviewedUnit'=>true,'gallery'=>['firstFive'=>array_reverse($refs),'private'=>$refs,'shared'=>[]]] : ['approvedCondo'=>true]);
            $zip->addFromString('metadata.json', json_encode($metadata));
            $zip->close();
            $bytes[$number] = file_get_contents($path);
            $preview = $send($bytes[$number], ['action'=>'preview']);
            $digests[] = $preview['digest'];
            $contexts[] = $preview['context'];
        }
        self::assertSame($contexts[0], $contexts[1]);
        $stage = ['action'=>'stage','digest'=>$digests[0], 'digests'=>$digests];
        $end = ['action'=>'import', 'selected'=>$selected, 'revision'=>$preview['revision'], 'digest'=>$digests[1], 'digests'=>$digests];
        $expired = $this->root.'/27.'.str_repeat('b', 64).'.1.part';
        touch($expired, time()-1900);
        $ticket = $send($bytes[1], $stage);
        self::assertFileDoesNotExist($expired);
        self::assertSame([], $gallery->photos($type, 1));
        try {
            $send($bytes[2], ['session'=>str_repeat('0', 48)] + $end);
            self::fail('Accepted an unrelated session');
        } catch (BadRequestHttpException) {
            self::assertSame([], $gallery->photos($type, 1));
        }
        $invalid = $end;
        $invalid['selected'][1]['caption'] = '';
        try {
            $send($bytes[2], $ticket + $invalid);
            self::fail('Accepted an invalid final edit');
        } catch (BadRequestHttpException) {
            self::assertSame([], $gallery->photos($type, 1));
        }
        $ticket = $send($bytes[1], $stage);
        self::assertSame(2, $send($bytes[2], $ticket + $end)['imported']);
        self::assertSame([], glob($this->root.'/*.part'));
        self::assertCount(2, $gallery->photos($type, 1));
        if ($unit) {
            $view = $pictures->view(1, null);
            self::assertSame(array_reverse(array_column($view['active'], 'id')), $view['channels']['Airbnb']['order']);
        }
        $this->expectException(BadRequestHttpException::class);
        $send($bytes[2], $ticket + $end);
    }
}

<?php

declare(strict_types=1);

// Synthetic images and temporary files only. No kernel, environment, network or MySQL.
use App\Service\PropertyPhotos\{PhotoVariants, PhotoPackage, Gallery};
use App\Service\Storage\PrivateFiles;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

if (PHP_SAPI !== 'cli') exit(1);
require dirname(__DIR__).'/vendor/autoload.php';
umask(0077);

function checkLimit(bool $ok, string $message): void
{
    if (!$ok) throw new LogicException($message);
}

function rejected(callable $attempt, string $expected): void
{
    try {
        $attempt();
    } catch (BadRequestHttpException $e) {
        checkLimit(str_contains($e->getMessage(), $expected), $e->getMessage());
        return;
    }
    throw new LogicException('Oversize fixture accepted.');
}

function jpegFixture(int $width, int $height): string
{
    $canvas = imagecreatetruecolor($width, $height);
    ob_start();
    imagejpeg($canvas);
    $jpeg = ob_get_clean();
    // EXIF orientation 6 forces the extra full-size rotation buffer.
    $exif = "Exif\0\0II".pack('vVvvvVVV', 42,8,1,0x0112,3,1,6,0);
    return substr($jpeg,0,2)."\xff\xe1".pack('n',strlen($exif)+2).$exif.substr($jpeg,2);
}

$start = microtime(true);
$bytes = str_pad(jpegFixture(8000,4000), PhotoVariants::MAX_BYTES, "\0");
$generated = PhotoVariants::generate($bytes);
checkLimit($generated['preview']['width']===800 && $generated['preview']['height']===1600, 'Rotation failed');
checkLimit($generated['original']['bytes']===$bytes, 'Original changed');
echo '32 MP rotated, 20 MiB. PHP peak '.ceil(memory_get_peak_usage(true)/1048576)." MiB\n";
unset($generated);
rejected(fn () => PhotoVariants::generate($bytes.'x'), '20 MB');
unset($bytes);
rejected(fn () => PhotoVariants::generate(jpegFixture(8001,4000)), '32 megapixels');
memory_reset_peak_usage();

$files = new PrivateFiles(':memory:');
$gallery = new Gallery($files);
$service = new PhotoPackage($files, $gallery);
$tmp = tmpfile();
$path = stream_get_meta_data($tmp)['uri'];
$zip = new ZipArchive();
checkLimit($zip->open($path, ZipArchive::OVERWRITE) === true, 'ZIP creation failed');
$rows = [];
$small = jpegFixture(240,120);
for ($i=0; $i<25; ++$i) {
    $key = "enhanced/$i.jpg";
    $rows[] = ['enhanced'=>$key,'originalFilename'=>"$i.jpg",'caption'=>'A','captionEs'=>'B','alt'=>'C','altEs'=>'D'];
    $zip->addFromString($key, str_pad($small.$i, intdiv(128*1048576-65536,25), "\0"));
    $zip->setCompressionName($key, ZipArchive::CM_STORE);
}
$zip->addFromString('metadata.json',json_encode(['version'=>2,'unit'=>'Fixture','photos'=>$rows], JSON_THROW_ON_ERROR));
checkLimit($zip->close(), 'ZIP close failed');
unset($zip);
memory_reset_peak_usage();
$stream = tmpfile();
$header = json_encode(['action'=>'preview'])."\n";
fwrite($stream,$header);
$size = stream_copy_to_stream(fopen($path,'rb'),$stream);
checkLimit($size > 127*1048576 && $size <= 128*1048576, 'Unexpected ZIP size');
rewind($stream);
$result = $service->process($stream,1,'Fixture',1);
checkLimit(count($result['photos'])===25, 'Incomplete preview');
checkLimit(ftruncate($stream,strlen($header)+128*1048576+1),'Cannot extend fixture');
rewind($stream);
rejected(fn () => $service->process($stream,1,'Fixture',1), '128 MB');
checkLimit(!$gallery->photos('unit',1),'Preview wrote photos');
echo "25 photos, $size ZIP bytes. PHP peak ".ceil(memory_get_peak_usage(true)/1048576)." MiB\n";
echo 'Oversize rejection passed. Total seconds '.round(microtime(true)-$start,2)."\n";

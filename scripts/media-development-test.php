<?php

declare(strict_types=1);

use App\Service\PropertyPhotos\PhotoVariants;
use App\Service\Storage\DevelopmentS3;
use App\Service\Storage\DevelopmentSession;
use Aws\Exception\AwsException;

require dirname(__DIR__).'/vendor/autoload.php';

function smokeTest(): void
{
    $storage = DevelopmentSession::open();
    echo "Verified development role via STS.\n";
    $base = bin2hex(random_bytes(16)).'-'.bin2hex(random_bytes(16)).'-';
    $storage->checkIsolation($base.'original');
    echo "Production HEAD returned 403. No production writes.\n";
    $image = imagecreatetruecolor(640, 480);
    imagefill($image, 0, 0, imagecolorallocate($image, 0, 103, 94));
    ob_start();
    imagepng($image);
    $variants = PhotoVariants::generate(ob_get_clean());
    $cleanup = [];
    try {
        foreach ($variants as $name=>$variant) {
            $key = $base.$name;
            $bytes = $variant['bytes'];
            $hash = hash('sha256', $bytes);
            $cleanup[$key] = $hash;
            $storage->put($key, $bytes);
            if ($storage->read($key, $hash) !== $bytes) throw new RuntimeException('Round trip failed.');
            echo "$name verified, versioned and encrypted.\n";
        }
    } finally {
        $failed = false;
        foreach ($cleanup as $key=>$hash) {
            try {
                $storage->remove($key, $hash);
                echo "Verified delete marker for ".substr($key,66).".\n";
            } catch (Throwable) {
                fwrite(STDERR, "Check cleanup for development/media/$key\n");
                $failed = true;
            }
        }
        if ($failed) throw new RuntimeException('Cleanup incomplete or upload unavailable.');
    }
}

try {
    smokeTest();
} catch (Throwable $e) {
    $reason = $e instanceof AwsException ? $e->getAwsErrorCode().' HTTP '.$e->getStatusCode()
        : ($e->getFile() === __FILE__ ? $e->getMessage() : get_class($e));
    fwrite(STDERR, "Media test stopped. $reason\n");
    exit(1);
}

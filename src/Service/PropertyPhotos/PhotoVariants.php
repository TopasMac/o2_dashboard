<?php

namespace App\Service\PropertyPhotos;

use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

final class PhotoVariants
{
    public const MAX_BYTES = 20 * 1024 * 1024;

    public static function filename(?string $filename): ?string
    {
        if ($filename === null || $filename === '') return null;
        // Browsers send a filename, never store a client directory or control characters.
        $name = basename(str_replace('\\', '/', $filename));
        if ($name === '' || strlen($name) > 1024 || !mb_check_encoding($name, 'UTF-8')
            || preg_match('/[\p{Cc}\x{202A}-\x{202E}\x{2066}-\x{2069}]/u', $name)) {
            throw new BadRequestHttpException('Invalid upload filename.');
        }
        return $name;
    }

    private static function decode(string $bytes): array
    {
        if (strlen($bytes) > self::MAX_BYTES) {
            throw new BadRequestHttpException('Maximum file size is 20 MB.');
        }
        $info = @getimagesizefromstring($bytes);
        if (!$info || !in_array($info[2], [IMAGETYPE_JPEG, IMAGETYPE_PNG, IMAGETYPE_WEBP], true)
            || $info[0] * $info[1] > 32000000 || max($info[0], $info[1]) > 16000
            || !($image = @imagecreatefromstring($bytes))) {
            throw new BadRequestHttpException('Choose a valid JPEG, PNG or WebP up to 32 megapixels.');
        }
        if ($info[2] === IMAGETYPE_JPEG && function_exists('exif_read_data')) {
            $stream = fopen('php://memory', 'w+b');
            fwrite($stream, $bytes);
            rewind($stream);
            $orientation = (int) (@exif_read_data($stream)['Orientation'] ?? 1);
            fclose($stream);
            if (in_array($orientation, [2, 4, 5, 7], true)) {
                imageflip($image, IMG_FLIP_HORIZONTAL);
            }
            $degrees = match ($orientation) {
                3, 4 => 180, 5, 8 => 90, 6, 7 => -90, default => 0,
            };
            if ($degrees) {
                $image = imagerotate($image, $degrees, 0);
            }
        }
        return [$image, $info];
    }

    public static function coverLayer(string $bytes): \GdImage
    {
        $info = @getimagesizefromstring($bytes);
        if (strlen($bytes) > 262144 || !$info || $info[2] !== IMAGETYPE_PNG
            || $info[0] !== 384 || $info[1] !== 1024 || !($layer = @imagecreatefromstring($bytes))) {
            throw new BadRequestHttpException('Invalid Airbnb cover layer.');
        }
        return $layer;
    }

    public static function branded(string $source, string $layer): string
    {
        $overlay = self::coverLayer($layer);
        [$image] = self::decode($source);
        if (!imageistruecolor($image)) imagepalettetotruecolor($image);
        imagealphablending($image, true);
        $height = imagesy($image);
        $width = max(1, min(imagesx($image), (int) round($height * 384 / 1024)));
        imagecopyresampled($image, $overlay, 0, 0, 0, 0, $width, $height, 384, 1024);
        ob_start();
        try {
            if (!imagepng($image) || !ob_get_length()) throw new \RuntimeException('Cover export failed.');
            return ob_get_contents();
        } finally {
            ob_end_clean();
        }
    }

    public static function generate(string $bytes): array
    {
        [$image, $info] = self::decode($bytes);
        $variants = ['original'=>[
            'bytes'=>$bytes, 'mime'=>$info['mime'], 'width'=>$info[0], 'height'=>$info[1],
        ]];
        foreach (['preview'=>1600, 'thumbnail'=>480] as $name=>$limit) {
            $w = imagesx($image);
            $h = imagesy($image);
            $ratio = min(1, $limit / max($w, $h));
            $width = max(1, (int) round($w * $ratio));
            $height = max(1, (int) round($h * $ratio));
            $scaled = imagecreatetruecolor($width, $height);
            imagealphablending($scaled, false);
            imagesavealpha($scaled, true);
            imagecopyresampled($scaled, $image, 0, 0, 0, 0, $width, $height, $w, $h);
            ob_start();
            try {
                if (!imagewebp($scaled, null, 85) || !ob_get_length()) {
                    throw new \RuntimeException('Preview generation failed.');
                }
                $variants[$name] = [
                    'bytes'=>ob_get_contents(), 'mime'=>'image/webp', 'width'=>$width, 'height'=>$height,
                ];
            } finally {
                ob_end_clean();
            }
        }

        return $variants;
    }
}

<?php

namespace App\Service\PropertyPhotos;

use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Component\String\Slugger\AsciiSlugger;
use ZipArchive;

final class ListingExport
{
    public function __construct(private Gallery $gallery)
    {
    }

    public function download(array $view, array $input): StreamedResponse
    {
        if (($input['revision'] ?? null) !== $view['revision']) {
            throw new ConflictHttpException('Refresh the gallery before exporting.');
        }
        $available = array_column($view['active'], null, 'id');
        $format = $input['format'] ?? 'legacy';
        $brief = $format === 'brief';
        $listing = $format === 'listing';
        $photos = [];
        $ids = $brief || $listing ? AirbnbPackage::ids($view, $brief) : ($input['ids'] ?? []);
        if (!is_array($ids) || !array_is_list($ids) || (!$brief && !$ids) || (!$brief && !$listing && count($ids) > 100)
            || count(array_filter($ids, 'is_string')) !== count($ids)
            || count(array_unique($ids)) !== count($ids) || array_diff($ids, array_keys($available))) {
            throw new BadRequestHttpException('Select 1–100 active photos from this unit.');
        }
        $areas = ['unit'=>array_column($view['areas'], null, 'key'),
            'condo'=>array_column($view['sharedAreas'], null, 'key')];
        $slugger = new AsciiSlugger();
        $folders = $files = [];
        $guide = ["Airbnb · Upload order", ''];
        // Stage one image at a time. ZipArchive needs its sources until close().
        $path = tempnam(sys_get_temp_dir(), 'hausin-');
        $zip = new ZipArchive();
        try {
            if (!$path || $zip->open($path, ZipArchive::OVERWRITE) !== true) {
                throw new \RuntimeException('Cannot create ZIP.');
            }
            foreach ($ids as $index=>$id) {
                $photo = $available[$id];
                $type = $photo['type'];
                $shared = $type === 'condo';
                $key = $shared ? $photo['division'] : $photo['roomId'];
                $name = ($shared ? 'Shared · ' : '').($photo['division'] ?: 'Unassigned');
                $group = $type.'|'.($key ?? 'unassigned').'|'.$name;
                if (!$brief && !$listing && !isset($folders[$group])) {
                    $area = $areas[$type][$key] ?? [];
                    $slug = substr((string) $slugger->slug($name, '_'), 0, 80) ?: 'Area';
                    $folders[$group] = sprintf('%02d_%s', count($folders) + 1, $slug);
                    $guide[] = $folders[$group].' · '.$name;
                    $guide[] = 'Room EN: '.($area['description'] ?? '');
                    $guide[] = 'Área ES: '.($area['descriptionEs'] ?? '');
                    $guide[] = '';
                }
                $image = $this->gallery->read($type, $photo['owner'], $id, $brief ? 'preview' : ($photo['hasEnhanced'] ? 'enhanced' : 'original'));
                $ext = match ($image['mime']) {
                    'image/jpeg'=>'jpg', 'image/png'=>'png', 'image/webp'=>'webp',
                };
                if ($brief || $listing) {
                    $room = AirbnbPackage::name($photo['division'] ?? '');
                    $entry = $brief ? sprintf('photos/%04d.%s', $index + 1, $ext)
                        : sprintf('%0*d_%s.%s', max(2, strlen((string) count($ids))), $index + 1, str_replace(' ', '_', $room), $ext);
                    $photos[] = ['file'=>$entry, 'source'=>$type, 'area'=>$photo['division'] ?: 'Unassigned',
                        'space'=>match ($room) {
                            'Rooftop Pool'=>'Pool', 'Sleeping Area'=>'Additional Photos', default=>$room,
                        }, 'description'=>$areas[$type][$key]['description'] ?? '',
                        'originalFilename'=>$photo['originalFilename'] ?? null,
                        'caption'=>$photo['caption'] ?? '', 'alt'=>$photo['alt'] ?? ''];
                } else {
                    $entry = sprintf('%s/%03d_%s.%s', $folders[$group], $index + 1, substr($folders[$group], 3), $ext);
                }
                $file = tmpfile();
                $files[] = $file;
                if (!$file || fwrite($file, $image['bytes']) !== strlen($image['bytes']) || !fflush($file)
                    || !$zip->addFile(stream_get_meta_data($file)['uri'], $entry)
                    || !$zip->setCompressionName($entry, ZipArchive::CM_STORE)) {
                    throw new \RuntimeException('Cannot stage image.');
                }
                unset($image);
                if ($brief || $listing) continue;
                $guide[] = $entry;
                foreach (['caption'=>'Caption EN', 'alt'=>'Alt EN', 'captionEs'=>'Pie de foto ES', 'altEs'=>'Alt ES'] as $field=>$label) {
                    $guide[] = $label.': '.$photo[$field];
                }
                $guide[] = '';
            }
            [$metadata, $content] = match ($format) {
                'brief'=>['brief.json', AirbnbPackage::manifest($input, $photos, $view['unitId'])],
                'listing'=>['Descriptions.html', AirbnbPackage::descriptions($photos)],
                default=>['Descriptions.txt', implode("\r\n", $guide)],
            };
            if (!$zip->addFromString($metadata, $content) || !$zip->close()
                || !($stream = fopen($path, 'rb'))) {
                throw new \RuntimeException('Cannot finalize ZIP.');
            }
        } finally {
            unset($zip, $files, $file);
            if ($path && is_file($path)) {
                unlink($path);
            }
        }
        return new StreamedResponse(static function () use ($stream) {
            try {
                fpassthru($stream);
            } finally {
                fclose($stream);
            }
        }, 200, ['Content-Type'=>'application/zip', 'Cache-Control'=>'private, no-store',
            'Content-Disposition'=>'attachment; filename="Airbnb.zip"', 'X-Content-Type-Options'=>'nosniff']);
    }
}

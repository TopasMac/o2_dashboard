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

    public function download(array $view, array $input, array $checks = []): StreamedResponse
    {
        if (($input['revision'] ?? null) !== $view['revision']) {
            throw new ConflictHttpException('Refresh the gallery before exporting.');
        }
        $available = array_column($view['active'], null, 'id');
        $format = $input['format'] ?? 'legacy';
        $brief = $format === 'brief';
        $pending = $format === 'pending';
        $standalone = $format === 'guide';
        $all = $format === 'library';
        $rooms = $all || $format === 'rooms';
        $archivedIds = [];
        if ($all) {
            // Unit exports never include the linked condo's archived library.
            $archivedIds = array_column(array_filter($view['archive'],
                static fn ($photo) => $photo['type'] === 'unit'), null, 'id');
            $available += $archivedIds;
            uasort($available, static fn ($a, $b) =>
                ($a['tourPosition'] ?? PHP_INT_MAX) <=> ($b['tourPosition'] ?? PHP_INT_MAX));
        }
        $listing = $rooms || in_array($format, ['listing', 'photos', 'guide', 'pending'], true);
        $photos = [];
        $ids = $all ? array_keys($available)
            : ($brief || $listing ? AirbnbPackage::ids($view, $brief) : ($input['ids'] ?? []));
        if (!is_array($ids) || !array_is_list($ids) || (!$brief && !$standalone && !$ids) || (!$brief && !$listing && count($ids) > 100)
            || count(array_filter($ids, 'is_string')) !== count($ids)
            || count(array_unique($ids)) !== count($ids) || array_diff($ids, array_keys($available))) {
            throw new BadRequestHttpException('Select 1–100 active photos from this unit.');
        }
        // The branded cover is a separate Airbnb asset. Keep the saved gallery untouched.
        $firstBatch = min(5, count($ids));
        $branded = $listing && !$rooms && $ids && isset($input['coverLayer']);
        if ($branded) {
            array_splice($ids, $firstBatch, 0, [$ids[0]]);
        }
        $areas = ['unit'=>array_column($view['areas'], null, 'key'),
            'condo'=>array_column($view['sharedAreas'], null, 'key')];
        $slugger = new AsciiSlugger();
        $folders = $files = $counts = [];
        $guide = ["Airbnb · Upload order", ''];
        // Stage one image at a time. ZipArchive needs its sources until close().
        $path = $standalone ? null : tempnam(sys_get_temp_dir(), 'hausin-');
        $zip = new ZipArchive();
        try {
            if (!$standalone && (!$path || $zip->open($path, ZipArchive::OVERWRITE) !== true)) {
                throw new \RuntimeException('Cannot create ZIP.');
            }
            foreach ($ids as $index=>$id) {
                $task = ($branded && $index === 0 ? 'cover:' : 'photo:').$id;
                $photo = $available[$id];
                $type = $photo['type'];
                $shared = $type === 'condo';
                // Number clean assets across the complete selection before skipping uploaded files.
                if ($rooms || ($pending && !($branded && $index === 0))) {
                    $division = $all && !empty($photo['airbnbOnly']) ? '' : trim($photo['division'] ?? '');
                    $space = AirbnbPackage::name($division);
                    $generic = $space === 'Additional Photos';
                    if ($all && $generic) $space = $division === '' ? 'Unassigned' : 'Other';
                    $folder = ($shared ? ($pending ? 'Shared/' : 'Condo/') : 'Unit/').(isset($archivedIds[$id])
                        ? 'Archived' : AirbnbPackage::roomFolder(ucfirst(strtolower($space))));
                    // Keep custom room names and original upload paths out of the ZIP.
                    $label = $generic
                        ? ($division === '' ? 'Unassigned' : 'Other') : $division;
                    $stem = strtolower((string) $slugger->slug($label, '_'));
                    $stem = preg_replace('/_(\d+)$/', '$1', $stem);
                    $stem = preg_replace('/^(?:full_)?bathroom(\d*)$/', 'WC$1', $stem);
                    $roomKey = $folder.'/'.$stem;
                    $counts[$roomKey] = ($counts[$roomKey] ?? 0) + 1;
                }
                if ($pending && !empty($checks[$task.':0'])) continue;
                $key = $shared ? $photo['division'] : $photo['roomId'];
                $description = AirbnbPackage::individual($photo['division']) ? '' : trim($areas[$type][$key]['description'] ?? '');
                if ($description !== '') $photo['caption'] = $description;
                $name = ($shared ? 'Shared · ' : '').($photo['division'] ?: 'Unassigned');
                $group = $type.'|'.($key ?? 'unassigned').'|'.$name;
                if (!$brief && !$listing && !isset($folders[$group])) {
                    $area = $areas[$type][$key] ?? [];
                    $slug = substr((string) $slugger->slug($name, '_'), 0, 80) ?: 'Area';
                    $folders[$group] = sprintf('%02d_%s', count($folders) + 1, $slug);
                    $guide[] = $folders[$group].' · '.$name;
                    if ($description !== '') $guide[] = 'Description: '.$description;
                    $guide[] = '';
                }
                $variant = $brief ? 'preview' : ($photo['hasEnhanced'] ? 'enhanced' : 'original');
                $image = $this->gallery->read($type, $photo['owner'], $id, $standalone ? 'thumbnail' : $variant);
                $mime = $standalone ? $this->gallery->exportMime($id, $variant) : $image['mime'];
                if ($branded && $index === 0) {
                    $layer = $input['coverLayer'];
                    if (!is_string($layer) || strlen($layer) > 350000 || !($bytes = base64_decode($layer, true))) {
                        throw new BadRequestHttpException('Invalid Airbnb cover.');
                    }
                    $mime = 'image/png';
                    $image = ['mime'=>'image/png', 'bytes'=>PhotoVariants::branded($image['bytes'], $bytes)];
                }
                $ext = match ($mime) {
                    'image/jpeg'=>'jpg', 'image/png'=>'png', 'image/webp'=>'webp',
                };
                if ($rooms || ($pending && $index >= $firstBatch)) {
                    $entry = sprintf('%s_%02d.%s', $roomKey, $counts[$roomKey], $ext);
                } elseif ($brief || $listing) {
                    $space = AirbnbPackage::name($photo['division'] ?? '');
                    if ($listing) {
                        $space = ucfirst(strtolower($space));
                        if ($branded && $index === 0) {
                            $space = 'Additional photos';
                            $description = '';
                        }
                        $root = $shared ? '02 - Shared/' : '01 - Unit/';
                        $folder = $index < $firstBatch
                            ? '00 - First 5' : $root.AirbnbPackage::roomFolder($space);
                        $entry = sprintf('%s/%0*d - %s%s.%s', $folder, max(2, strlen((string) count($ids))),
                            $index + 1, $space, $index === 0 ? ' - Cover' : ($branded && $index === $firstBatch ? ' - Clean' : ''), $ext);
                    } else {
                        $entry = sprintf('photos/%04d.%s', $index + 1, $ext);
                    }
                    $identity = $brief ? ['id'=>$id, 'airbnb'=>$shared || in_array($id, $view['channels']['Airbnb']['order'], true)] : [];
                    if ($branded) {
                        $identity['featured'] = $index < $firstBatch;
                        $identity['coverVersion'] = match ($index) {
                            0 => 'branded', $firstBatch => 'clean', default => null,
                        };
                    }
                    $photos[] = $identity + ['file'=>$entry, 'source'=>$type, 'area'=>$photo['division'] ?: 'Unassigned',
                        'space'=>$space, 'description'=>$description,
                        'originalFilename'=>$photo['originalFilename'] ?? null,
                        'caption'=>$photo['caption'] ?? '', 'alt'=>$photo['alt'] ?? ''];
                } else {
                    $entry = sprintf('%s/%03d_%s.%s', $folders[$group], $index + 1, substr($folders[$group], 3), $ext);
                }
                if ($standalone) {
                    $photos[$index]['thumbnail'] = 'data:'.$image['mime'].';base64,'.base64_encode($image['bytes']);
                    continue;
                }
                $file = tmpfile();
                $files[$entry] = $file;
                if (!$file || fwrite($file, $image['bytes']) !== strlen($image['bytes']) || !fflush($file)) {
                    throw new \RuntimeException('Cannot stage image.');
                }
                unset($image);
                if ($brief || $listing) continue;
                $guide[] = $entry;
                foreach (['caption'=>'Description', 'alt'=>'Visual description'] as $field=>$label) {
                    if ($description !== '' && $field === 'caption') continue;
                    $guide[] = $label.': '.$photo[$field];
                }
                $guide[] = '';
            }
            if ($standalone) {
                $former = [];
                foreach ($checks as $key=>$checked) {
                    if ($checked && preg_match('/^(?:photo|cover):([a-f0-9]{32}):0$/D', $key, $match)) {
                        $former[$match[1]] = $match[1];
                    }
                }
                $archived = $former && !empty($view['condoId']) ? $this->gallery->photos('condo', $view['condoId'], true) : [];
                foreach (array_merge($view['active'], $view['archive'] ?? [], $archived) as $old) {
                    $id = $old['id'];
                    if (empty($checks['photo:'.$id.':0']) && empty($checks['cover:'.$id.':0'])) continue;
                    $former[$id] = ($old['division'] ?: 'Other').' · '.($old['originalFilename'] ?? $old['alt'] ?? $id);
                }
                $html = AirbnbPackage::descriptions($photos, $view['unitId'], $ids, $former);
                return new StreamedResponse(static function () use ($html) { echo $html; }, 200, [
                    'Content-Type'=>'text/plain; charset=UTF-8', 'Cache-Control'=>'private, no-store',
                    'X-Content-Type-Options'=>'nosniff',
                ]);
            }
            if ($pending && !$files) throw new BadRequestHttpException('All selected photos are already marked uploaded.');
            if ($listing) uksort($files, 'strnatcasecmp');
            foreach ($files as $entry=>$file) {
                if (!$zip->addFile(stream_get_meta_data($file)['uri'], $entry)
                    || !$zip->setCompressionName($entry, ZipArchive::CM_STORE)) {
                    throw new \RuntimeException('Cannot add image to ZIP.');
                }
            }
            [$metadata, $content] = match ($format) {
                'pending','photos','rooms','library'=>[null, null],
                'brief'=>['brief.json', AirbnbPackage::manifest($input, $photos, $view['unitId'], [
                    'unitName'=>$view['unitName'] ?? null, 'unitNumber'=>$view['unitNumber'] ?? null,
                    'hasCommonAreaCode'=>$view['hasCommonAreaCode'] ?? false,
                    'revision'=>$view['revision'], 'airbnbOrder'=>AirbnbPackage::ids($view, false),
                    'branded'=>($input['branded'] ?? false) === true,
                ])],
                'listing'=>['Airbnb Listing Guide - HausIn.html', AirbnbPackage::descriptions($photos, $view['unitId'], $ids)],
                default=>['Descriptions.txt', implode("\r\n", $guide)],
            };
            if (($metadata !== null && !$zip->addFromString($metadata, $content)) || !$zip->close()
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

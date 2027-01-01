<?php

namespace App\Service\PropertyPhotos;

use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use ZipArchive;

final class CondoSnapshot
{
    private const HEADERS = ['Cache-Control'=>'private, no-store', 'X-Content-Type-Options'=>'nosniff'];

    public static function download(Gallery $gallery, SharedGallery $shared, int $id, string $name, array $input): Response
    {
        $format = $input['format'] ?? 'brief';
        $html = $format === 'guide';
        $originals = in_array($format, ['selected', 'all'], true);
        $view = $shared->read($id);
        $data = ['snapshotVersion'=>1, 'condoId'=>$id, 'condo'=>$name, 'revision'=>$view['revision'],
            'enabledAmenities'=>$view['enabledAmenities'] + ['Other'=>true], 'amenityNotes'=>$view['amenityNotes'],
            'areas'=>array_map(static fn ($a) => array_intersect_key($a, ['key'=>true, 'description'=>true]), $view['areas']), 'photos'=>[]];
        foreach (['city','googleMaps','neighborhoodNotes','neighborhoodOutput','guestAccess','otherThingsToNote','aboutHausIn'] as $key) {
            $value = $input[$key] ?? '';
            if (!is_string($value) || mb_strlen($value) > 12000) {
                throw new BadRequestHttpException('Check the condo brief fields.');
            }
            $data[$key] = $value;
        }
        $pin = $input['coordinates'] ?? [];
        if (is_numeric($pin['latitude'] ?? null) && is_numeric($pin['longitude'] ?? null)) {
            $data['coordinates'] = ['latitude'=>(float)$pin['latitude'], 'longitude'=>(float)$pin['longitude']];
        }
        $tmp = tmpfile();
        $path = stream_get_meta_data($tmp)['uri'];
        $zip = new ZipArchive();
        if (!$html && $zip->open($path, ZipArchive::OVERWRITE) !== true) {
            throw new \RuntimeException('Cannot create snapshot.');
        }
        usort($view['active'], AirbnbPackage::sharedOrder(...));
        $parts = [];
        $guide = $data;
        $previewSize = 0;
        $size = 0;
        foreach (['active','archive'] as $group) {
            $archive = $group === 'archive';
            foreach ($view[$group] as $photo) {
                $area = trim($photo['division'] ?? '') ?: 'Unassigned';
                if ($format === 'selected' && ($archive || $area === 'Unassigned')) {
                    continue;
                }
                $variant = $html || ($archive && !$originals) ? 'thumbnail' : 'original';
                $image = $gallery->read('condo', $id, $photo['id'], $variant);
                $size += strlen($image['bytes']);
                if ($size > ($html ? 16000000 : 512000000)) {
                    throw new BadRequestHttpException('Condo snapshot exceeds the export size limit.');
                }
                $ext = match ($image['mime']) {
                    'image/jpeg'=>'jpg', 'image/png'=>'png', 'image/webp'=>'webp',
                };
                $row = array_intersect_key($photo, array_flip(['id','originalFilename','caption','alt','recommendation','tag']));
                $row['archived'] = $archive;
                $row['room'] = $photo['division'] ?: null;
                if ($html) {
                    $row['src'] = 'data:'.$image['mime'].';base64,'.base64_encode($image['bytes']);
                } else {
                    $row['file'] = ($archive ? 'archived/thumbnails/' : 'photos/').$photo['id'].'.'.$ext;
                    if ($originals) {
                        $folder = $archive ? 'Archived' : (preg_replace('/[^a-zA-Z0-9 _-]+/', '_', $area) ?: 'Other');
                        $row['file'] = sprintf('%s/%03d_%s.%s', $folder, count($parts) + 1, $folder, $ext);
                    } else {
                        $thumb = $archive ? $image : $gallery->read('condo', $id, $photo['id'], 'thumbnail');
                        $previewSize += strlen($thumb['bytes']);
                        if ($previewSize > 16000000) {
                            throw new BadRequestHttpException('Condo guide exceeds the export size limit.');
                        }
                        $guide['photos'][] = $row + ['src'=>'data:'.$thumb['mime'].';base64,'.base64_encode($thumb['bytes'])];
                        $row['sha256'] = hash('sha256', $image['bytes']);
                    }
                    $part = tmpfile();
                    if (fwrite($part, $image['bytes']) !== strlen($image['bytes'])
                        || !$zip->addFile(stream_get_meta_data($part)['uri'], $row['file'])) {
                        throw new \RuntimeException('Cannot add photo.');
                    }
                    $parts[] = $part;
                }
                $data['photos'][] = $row;
            }
        }
        if ($shared->read($id)['revision'] !== $view['revision']) {
            throw new ConflictHttpException('Gallery changed during export.');
        }
        if ($html) {
            return new Response(self::guide($data), 200, self::HEADERS + ['Content-Type'=>'text/html; charset=utf-8',
                'Content-Disposition'=>'attachment; filename="Condo-'.$id.'.html"']);
        }
        if ($originals && !$parts) {
            throw new BadRequestHttpException('No photos to download.');
        }
        if (!$originals && (!$zip->addFromString('condo.json', json_encode($data, JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT))
            || !$zip->addFromString('photo-guide.html', self::guide($guide)))) {
            throw new \RuntimeException('Cannot attach condo content.');
        }
        if (!$zip->close()) {
            throw new \RuntimeException('Cannot finish condo snapshot.');
        }
        // ZipArchive replaces the original inode, so reopen before the temporary file is released.
        $stream = fopen($path, 'rb');
        return new StreamedResponse(static function () use ($stream) {
            try { fpassthru($stream); } finally { fclose($stream); }
        }, 200, self::HEADERS + ['Content-Type'=>'application/zip','Content-Disposition'=>'attachment; filename="Condo-'.$id.'.zip"']);
    }

    private static function guide(array $data): string
    {
        $escape = static fn ($v) => htmlspecialchars((string)$v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $out = <<<'HTML'
<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>HausIn · Condo photo guide</title><style>
body{font:16px/1.5 system-ui;color:#173d39;background:#f5f6f3;margin:4vw}h1,h2{font-family:Georgia,serif}
section{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(290px,100%),1fr));gap:16px}
article{background:white;padding:14px;border-radius:14px;overflow-wrap:anywhere}p{white-space:pre-wrap;max-width:75ch}
img{width:100%;height:210px;object-fit:contain;background:#eef3f2}small{color:#576b67}</style>
HTML;
        $out .= '<h1>'.$escape($data['condo']).'</h1><p>'.$escape($data['neighborhoodOutput']).'</p>';
        // Only recreate the exact label markup after escaping all user-supplied content.
        $format = static fn ($text) => preg_replace('~&lt;b&gt;([^&<>\r\n]{1,100})&lt;/b&gt;~', '<strong>$1</strong>', $escape($text));
        $out .= '<h2>Guest access</h2><p>'.$format($data['guestAccess']).'</p>';
        if ($data['otherThingsToNote'] !== '') {
            $out .= '<h2>Other things to note</h2><p>'.$format($data['otherThingsToNote']).'</p>';
            $out .= '<p>'.$format($data['aboutHausIn']).'</p>';
        }
        $areas = array_column($data['areas'], null, 'key');
        $groups = [];
        foreach (array_keys($data['enabledAmenities']) as $name) {
            if (CondoAmenities::photoArea($name) === $name) $groups[$name] = [];
        }
        foreach ($data['photos'] as $p) {
            $groups[$p['archived'] ? 'Archived' : ($p['room'] ?: 'Unassigned')][] = $p;
        }
        foreach ($groups as $name=>$rows) {
            $out .= '<h2>'.$escape($name).' · '.count($rows).'</h2>';
            $description = AirbnbPackage::individual($name) ? '' : ($areas[$name]['description'] ?? '');
            if ($description !== '') $out .= '<p>'.$escape($description).'</p>';
            $out .= '<section>';
            foreach ($rows as $row) {
                $out .= '<article><img src="'.$row['src'].'" alt="'.$escape($row['alt']).'"><small>'.
                    $escape(($row['room'] ?? 'Unassigned').' · '.$row['originalFilename']).'</small>';
                if ($description === '') $out .= '<p>'.$escape($row['caption']).'</p>';
                $out .= '<details><summary>Visual descriptions</summary><p>'.$escape($row['alt']).'</p></details></article>';
            }
            $out .= '</section>';
        }
        return $out.'</html>';
    }
}

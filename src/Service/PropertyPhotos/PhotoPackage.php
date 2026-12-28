<?php

namespace App\Service\PropertyPhotos;

use App\Service\Storage\PrivateFiles;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use ZipArchive;

final class PhotoPackage
{
    private const MAX_SIZE = 128 * 1024 * 1024;
    private const JSON_LIMIT = 512 * 1024;

    public function __construct(private PrivateFiles $files, private Gallery $gallery)
    {
    }

    // A single JSON line precedes the ZIP. Both requests are stateless and independently validated.
    public function process($stream, int $owner, string $name, int $actor, string $type = 'unit', ?SharedGallery $shared = null): array
    {
        if ($type === 'condo' && !$shared) {
            throw new \LogicException('Condo imports require a shared gallery revision.');
        }
        $line = fgets($stream, self::JSON_LIMIT);
        $request = json_decode($line ?: '', true, 8);
        $preview = ($request['action'] ?? null) === 'preview';
        if (!$preview && (($request['action'] ?? null) !== 'import' || !is_array($request['selected'] ?? null))) {
            throw new BadRequestHttpException('Invalid import request.');
        }
        $temp = tmpfile();
        $size = stream_copy_to_stream($stream, $temp, self::MAX_SIZE + 1);
        if (!$size || $size > self::MAX_SIZE) {
            throw new BadRequestHttpException('Choose a ZIP up to 128 MB.');
        }
        fflush($temp);
        $path = stream_get_meta_data($temp)['uri'];
        $digest = hash_file('sha256', $path);
        if (!$preview && ($request['digest'] ?? null) !== $digest) {
            throw new BadRequestHttpException('Package changed. Preview it again.');
        }
        $zip = new ZipArchive();
        if ($zip->open($path, ZipArchive::RDONLY | ZipArchive::CHECKCONS) !== true) {
            throw new BadRequestHttpException('Cannot open this ZIP.');
        }
        try {
            [$photos, $areas] = $this->manifest($zip, $type, $owner, $name);
            if ($preview) {
                $revision = $type === 'condo' && $shared ? $shared->read($owner)['revision'] : null;
                return ['revision'=>$revision, 'digest'=>$digest, 'areas'=>$areas, 'photos'=>$this->review($zip, $photos, $type, $owner)];
            }
            return $this->files->write(function () use ($zip, $photos, $type, $owner, $actor, $request, $shared) {
                $this->files->db->executeStatement('UPDATE photos SET position=position WHERE 0');
                if ($type === 'condo' && $shared && ($request['revision'] ?? null) !== $shared->read($owner)['revision']) {
                    throw new \Symfony\Component\HttpKernel\Exception\ConflictHttpException('Preview the changed condo gallery again.');
                }
                $allowed = $type === 'condo' ? [...CondoAmenities::areas($this->files->db, $owner), 'Other'] : [];
                $descriptions = $request['areas'] ?? [];
                if (!is_array($descriptions) || !array_is_list($descriptions) || count($descriptions) > 100) {
                    throw new BadRequestHttpException('Invalid area selection.');
                }
                $used = [];
                foreach ($descriptions as $area) {
                    $valid = $type === 'unit' ? is_int($area['key'] ?? null) : in_array($area['key'] ?? null, $allowed, true);
                    if (!$valid || isset($used[$area['key']])) {
                        throw new BadRequestHttpException('Choose a different configured area for each description.');
                    }
                    $used[$area['key']] = true;
                    $this->gallery->saveArea($type, $owner, $area);
                }
                $count = $updated = 0;
                $current = $type === 'condo' ? $this->current($owner) : [];
                foreach ($photos as $index=>$photo) {
                    if (!isset($request['selected'][$index])) {
                        continue;
                    }
                    $edit = $request['selected'][$index];
                    $text = $this->text($edit);
                    $master = $this->read($zip, $photo['enhanced']);
                    $hash = hash('sha256', $master);
                    $existing = $current[$hash] ?? null;
                    if (isset($edit['update'])) {
                        if (!$existing || $edit['update'] !== $existing['token']) {
                            throw new BadRequestHttpException('Photo changed. Preview again.');
                        }
                        unset($current[$hash]);
                    } elseif ($this->exists($type, $owner, $hash)
                        || (isset($photo['original']) && $this->exists($type, $owner, hash('sha256', $this->read($zip, $photo['original']))))) {
                        throw new BadRequestHttpException('Duplicate photo. Preview the package again.');
                    }
                    if ($type === 'condo') {
                        $division = $edit['division'] ?? '';
                        if (isset($edit['roomId']) || ($division !== '' && !in_array($division, $allowed, true))) {
                            throw new BadRequestHttpException('Choose a currently enabled condo amenity or leave the photo unassigned.');
                        }
                        $text['division'] = $existing ? $existing['division'] : $division;
                    }
                    if ($existing) {
                        $id = $existing['id'];
                        ++$updated;
                    } else {
                        $id = $this->gallery->upload($type, $owner, $actor, $master, $edit['roomId'] ?? null, $photo['originalFilename']);
                        ++$count;
                    }
                    $this->gallery->change($type, $owner, $actor, $id, ['action'=>'edit','labels'=>$existing['labels'] ?? []] + $text);
                    if (isset($photo['recommendation'])) {
                        $this->files->db->executeStatement('REPLACE INTO photo_guide VALUES (?,?)',
                            [$id, json_encode($photo['recommendation'], JSON_THROW_ON_ERROR)]);
                    }
                }
                if ((!$count && !$updated && !$descriptions) || $count + $updated !== count($request['selected'])) {
                    throw new BadRequestHttpException('Invalid photo selection.');
                }
                return ['imported'=>$count] + ($updated ? ['updated'=>$updated] : []);
            });
        } finally {
            $zip->close();
            fclose($temp);
        }
    }

    private function manifest(ZipArchive $zip, string $type, int $owner, string $name): array
    {
        $total = 0;
        $entries = [];
        $seen = [];
        if ($zip->numFiles > 53) {
            throw new BadRequestHttpException('Use at most 25 photos.');
        }
        for ($i = 0; $i < $zip->numFiles; ++$i) {
            $stat = $zip->statIndex($i);
            $key = $stat['name'];
            $total += $stat['size'];
            if (isset($seen[mb_strtolower($key)]) || $stat['encryption_method'] !== 0
                || $stat['size'] > ($key === 'metadata.json' ? self::JSON_LIMIT : PhotoVariants::MAX_BYTES)
                || $total > self::MAX_SIZE) {
                throw new BadRequestHttpException('Duplicate path, encrypted file or oversized package.');
            }
            $seen[mb_strtolower($key)] = true;
            if (!in_array($key, ['originals/', 'enhanced/', 'metadata.json'], true)) {
                $entries[$key] = true;
            }
        }
        $data = json_decode($this->read($zip, 'metadata.json'), true, 8);
        $photos = $data['photos'] ?? null;
        $version = $data['version'] ?? null;
        if (!in_array($version, [1, 2], true) || !is_array($photos) || !array_is_list($photos) || !$photos || count($photos) > 25) {
            throw new BadRequestHttpException('Expected metadata.json version 1 or 2 with 1–25 photos.');
        }
        $other = $type === 'unit' ? 'condo' : 'unit';
        if (($data[$type] ?? null) !== $name || array_key_exists($other, $data) || array_key_exists($other.'Id', $data)
            || ($type === 'condo' && ($version !== 2 || !isset($data['condoId'])))
            || ($data[$type.'Id'] ?? $owner) !== $owner) {
            throw new BadRequestHttpException("This package belongs to a different $type. Check the name and ID.");
        }
        $paths = $version === 1 ? ['original'=>'originals', 'enhanced'=>'enhanced'] : ['enhanced'=>'enhanced'];
        foreach ($photos as $index=>$photo) {
            $this->text($photo);
            if (isset($photo['recommendation'])) {
                $rec = $photo['recommendation'];
                if (!is_array($rec) || !in_array($rec['decision'] ?? null, ['use','archive'], true)
                    || !is_int($rec['order'] ?? null) || $rec['order'] < 1
                    || !is_string($rec['reason'] ?? null) || mb_strlen($rec['reason']) > 500) {
                    throw new BadRequestHttpException('Invalid photo recommendation.');
                }
                $photos[$index]['recommendation'] = array_intersect_key($rec, array_flip(['decision','order','reason']));
            }
            if (isset($photo['room']) && (!is_string($photo['room']) || mb_strlen($photo['room']) > 100)) {
                throw new BadRequestHttpException('Invalid room suggestion.');
            }
            foreach ($paths as $field=>$folder) {
                $key = $photo[$field] ?? null;
                if (!is_string($key) || !isset($entries[$key]) || !str_starts_with($key, $folder.'/')
                    || !preg_match('~^[^/]+/[^/\x5c\p{C}]+\.(?:jpe?g|png|webp)$~iuD', $key)) {
                    throw new BadRequestHttpException("Missing, reused or invalid $field path.");
                }
                unset($entries[$key]);
            }
            if ($version === 1) {
                $photos[$index]['originalFilename'] = basename($photo['original']);
            } else {
                $filename = $photo['originalFilename'] ?? null;
                if (!is_string($filename) || strlen($filename) > 1024
                    || !preg_match('~^[^/\x5c\p{C}]+\.(?:jpe?g|png|webp)$~iuD', $filename)) {
                    throw new BadRequestHttpException('Invalid originalFilename.');
                }
                if (array_key_exists('original', $photo)) {
                    throw new BadRequestHttpException('Remove unlisted source references from version 2.');
                }
            }
        }
        if ($entries) {
            throw new BadRequestHttpException('Remove unlisted files from the ZIP.');
        }
        $areas = $data['areas'] ?? [];
        if (!is_array($areas) || !array_is_list($areas) || count($areas) > 100) {
            throw new BadRequestHttpException('Invalid room descriptions.');
        }
        foreach ($areas as $i=>$area) {
            if (!is_string($area['name'] ?? null) || trim($area['name']) === '' || mb_strlen($area['name']) > 100) {
                throw new BadRequestHttpException('Check the suggested room name.');
            }
            $areas[$i] = ['name'=>trim($area['name'])] + Gallery::areaText($area);
        }
        return [$photos, $areas];
    }

    private function text(mixed $row): array
    {
        $text = [];
        foreach (['caption'=>1000, 'alt'=>500, 'captionEs'=>1000, 'altEs'=>500] as $key=>$max) {
            if (!is_string($row[$key] ?? null) || !trim($row[$key]) || mb_strlen($row[$key]) > $max) {
                throw new BadRequestHttpException("Provide $key (1–$max characters) for each photo.");
            }
            $text[$key] = trim($row[$key]);
        }
        return $text;
    }

    private function read(ZipArchive $zip, string $key): string
    {
        $stat = $zip->statName($key);
        $bytes = $stat ? $zip->getFromName($key, $stat['size'] + 1) : false;
        if (!$bytes || strlen($bytes) !== $stat['size'] || crc32($bytes) !== $stat['crc']) {
            throw new BadRequestHttpException("Missing or damaged file: $key");
        }
        return $bytes;
    }

    private function exists(string $type, int $owner, string $hash): bool
    {
        return (bool) $this->files->db->fetchOne(
            "SELECT 1 FROM photos p JOIN objects o ON p.id=o.file_id
             WHERE p.owner_type=? AND p.owner_id=? AND o.variant IN ('original','enhanced') AND o.checksum=?", [$type, $owner, $hash]);
    }

    private function current(int $owner): array
    {
        $hashes = $this->files->db->fetchAllKeyValue("SELECT p.id,o.checksum FROM photos p JOIN objects o ON p.id=o.file_id
            WHERE p.owner_type='condo' AND p.owner_id=? AND p.archived=0 AND o.variant='original'", [$owner]);
        $result = [];
        foreach ($this->gallery->photos('condo', $owner) as $photo) {
            $photo['token'] = hash('sha256', json_encode($photo, JSON_THROW_ON_ERROR));
            $result[$hashes[$photo['id']]] = $photo;
        }
        return $result;
    }

    private function review(ZipArchive $zip, array $photos, string $type, int $owner): array
    {
        $rows = $seen = [];
        $current = $type === 'condo' ? $this->current($owner) : [];
        foreach ($photos as $photo) {
            $row = $this->text($photo) + ['room'=>$photo['room'] ?? null, 'filename'=>$photo['originalFilename']];
            $hashes = [];
            foreach (isset($photo['original']) ? ['original','enhanced'] : ['enhanced'] as $key) {
                $bytes = $this->read($zip, $photo[$key]);
                $hashes[] = hash('sha256', $bytes);
                $thumb = PhotoVariants::generate($bytes)['thumbnail'];
                $row[$key] = 'data:'.$thumb['mime'].';base64,'.base64_encode($thumb['bytes']);
            }
            if (isset($photo['recommendation'])) {
                $row['recommendation'] = $photo['recommendation'];
            }
            $existing = $current[$hashes[0]] ?? null;
            if ($existing && !isset($seen[$hashes[0]])) {
                $before = array_intersect_key($existing, $this->text($photo));
                if ($before != $this->text($photo) || (isset($row['recommendation'])
                    && $row['recommendation'] != ($existing['recommendation'] ?? null))) {
                    $row['update'] = $existing['token'];
                    $row['previous'] = $before;
                    $row['room'] = $existing['division'];
                }
            }
            $row['duplicate'] = false;
            foreach (array_unique($hashes) as $hash) {
                if (isset($seen[$hash]) || (!isset($row['update']) && $this->exists($type, $owner, $hash))) {
                    $row['duplicate'] = true;
                    break;
                }
            }
            if (!$row['duplicate']) {
                $seen += array_fill_keys($hashes, true);
            }
            $rows[] = $row;
        }
        return $rows;
    }
}

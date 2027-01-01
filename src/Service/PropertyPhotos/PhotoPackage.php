<?php

namespace App\Service\PropertyPhotos;

use App\Service\Storage\PrivateFiles;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use ZipArchive;

final class PhotoPackage
{
    private const MAX_SIZE = 128 * 1024 * 1024;
    private const JSON_LIMIT = 512 * 1024;

    public function __construct(private PrivateFiles $files, private Gallery $gallery, private ImportBatches $batches = new ImportBatches())
    {
    }

    // A single JSON line precedes the ZIP. Each upload is independently validated.
    public function process($stream, int $owner, string $name, int $actor, string $type = 'unit', ?SharedGallery $shared = null, ?int $condoId = null): array
    {
        if ($type === 'condo' && !$shared) {
            throw new \LogicException('Condo imports require a shared gallery revision.');
        }
        $line = fgets($stream, self::JSON_LIMIT);
        $request = json_decode($line ?: '', true, 8);
        $preview = ($request['action'] ?? null) === 'preview';
        if (!$preview && ($request['action'] ?? null) !== 'stage' && (($request['action'] ?? null) !== 'import' || !is_array($request['selected'] ?? null))) {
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
            if ($preview && $type === 'unit' && $zip->numFiles === 1 && $zip->getNameIndex(0) === 'listing.json') {
                return ['listingOnly'=>true, 'listing'=>AirbnbPackage::draft($path, $owner)];
            }
            [$photos, $areas, $workflow, $batch] = $this->manifest($zip, $type, $owner, $name);
            $context = $workflow;
            unset($context['replacements']);
            $signature = hash('sha256', serialize([$areas, $context]));
            $pictures = isset($workflow['gallery']) ? new UnitPictures($this->files, $this->gallery) : null;
            if ($preview) {
                $view = $type === 'condo' ? $shared->read($owner) : ($pictures?->view($owner, $condoId) ?? []);
                $revision = $view['revision'] ?? null;
                if (isset($workflow['baseRevision']) || isset($workflow['unitUpdate'])) {
                    $workflow['changes'] = $this->changes($workflow, $view);
                }
                return ($batch ? ['batch'=>$batch, 'context'=>$signature] : []) + $workflow + ['revision'=>$revision, 'digest'=>$digest, 'areas'=>$areas, 'photos'=>$this->review($zip, $photos, $type, $owner)];
            }
            if (!$batch) {
                if ($request['action'] !== 'import' || isset($request['digests'])) throw new BadRequestHttpException('Expected a complete ZIP.');
                return $this->commit($owner, $actor, $type, $shared, $condoId, $request, $workflow, $photos, array_fill(0, count($photos), $zip));
            }
            return $this->batches->receive($actor, "$type/$owner/$signature", $request, $batch['number'], $batch['total'], $path,
                function ($paths) use ($type, $owner, $name, $actor, $shared, $condoId, $request, $context, $areas) {
                    $all = $sources = $archives = $combined = [];
                    try {
                        foreach ($paths as $index=>$file) {
                            $part = new ZipArchive();
                            if ($part->open($file, ZipArchive::RDONLY | ZipArchive::CHECKCONS) !== true) {
                                throw new BadRequestHttpException('Cannot open upload batch.');
                            }
                            $archives[] = $part;
                            [$rows, $descriptions, $settings, $info] = $this->manifest($part, $type, $owner, $name);
                            $replacements = $settings['replacements'] ?? [];
                            unset($settings['replacements']);
                            if ($settings !== $context || $descriptions !== $areas || $info['number'] !== $index+1
                                || $info['total'] !== count($paths) || array_intersect_key($combined, $replacements)) {
                                throw new BadRequestHttpException('Mismatched upload batches.');
                            }
                            $combined += $replacements;
                            foreach ($rows as $row) {
                                $all[] = $row;
                                $sources[] = $part;
                            }
                        }
                        if ($combined) $context['replacements'] = $combined;
                        return $this->commit($owner, $actor, $type, $shared, $condoId, $request, $context, $all, $sources);
                    } finally {
                        foreach ($archives as $archive) $archive->close();
                    }
                });
        } finally {
            $zip->close();
            fclose($temp);
        }
    }

    private function commit(int $owner, int $actor, string $type, ?SharedGallery $shared, ?int $condoId, array $request, array $workflow, array $photos, array $sources): array
    {
        $pictures = isset($workflow['gallery']) ? new UnitPictures($this->files, $this->gallery) : null;
        $enableExterior = false;
        $profile = null;
        $saveExterior = function () use ($owner, &$enableExterior, &$profile) {
            if (!$enableExterior) return;
            $input = CondoAmenities::read($this->files->db, $owner);
            if ($input['amenities']['exterior'] ?? false) return;
            $input['amenities']['exterior'] = true;
            $profile = $this->files->configuration
                ? $this->files->configuration->saveCondo($this->files, $owner, $input, false)
                : CondoAmenities::save($this->files->db, $owner, $input);
        };
        $import = function () use (&$enableExterior, $sources, $photos, $type, $owner, $actor, $request, $shared, $workflow, $pictures, $condoId) {
            $this->files->db->executeStatement('UPDATE photos SET position=position WHERE 0');
            $view = $type === 'condo' ? $shared->read($owner) : ($pictures?->view($owner, $condoId) ?? []);
            if (($pictures || $type === 'condo') && ($request['revision'] ?? null) !== $view['revision']) {
                throw new \Symfony\Component\HttpKernel\Exception\ConflictHttpException('Preview the changed gallery again.');
            }
            $changes = $this->changes($workflow, $view);
            if ($type === 'condo') {
                foreach ($changes as $change) {
                    if ($change['room'] === 'Exterior' && $change['action'] !== 'Archive') $enableExterior = true;
                }
            }
            if ($changes && ($request['applyChanges'] ?? false) !== true) {
                throw new BadRequestHttpException('Confirm the existing photo changes.');
            }
            $listings = $type === 'condo' ? $shared->listings($view, $owner) : [];
            $replacements = [];
            $allowed = $type === 'condo' ? [...CondoAmenities::areas($this->files->db, $owner), 'Other'] : [];
            $descriptions = $request['areas'] ?? [];
            if (!is_array($descriptions) || !array_is_list($descriptions) || count($descriptions) > 100) {
                throw new BadRequestHttpException('Invalid area selection.');
            }
            if (isset($workflow['unitUpdate']) && empty($workflow['gallery']['full']) && $descriptions) {
                throw new BadRequestHttpException('Photo updates preserve room descriptions.');
            }
            $used = [];
            foreach ($descriptions as $area) {
                $valid = $type === 'unit' ? is_int($area['key'] ?? null) : in_array($area['key'] ?? null, $allowed, true);
                if (!$valid || isset($used[$area['key']])) {
                    throw new BadRequestHttpException('Choose a different configured area for each description.');
                }
                $used[$area['key']] = true;
                if (isset($workflow['roomDescriptions'])) self::checkLength($area);
                $this->gallery->saveArea($type, $owner, $area);
            }
            $byRoom = isset($workflow['roomDescriptions']) ? array_column($this->gallery->areas($type, $owner), 'description', 'key') : [];
            $count = $updated = 0;
            $current = $type === 'condo' ? $this->current($owner) : [];
            foreach ($photos as $index=>$photo) {
                $zip = $sources[$index];
                if (isset($photo['replaces']) && (!isset($request['selected'][$index]) || isset($request['selected'][$index]['update']))) {
                    throw new BadRequestHttpException('Include each replacement or revise the condo review.');
                }
                if (!isset($request['selected'][$index])) {
                    continue;
                }
                $edit = $request['selected'][$index];
                if (isset($workflow['roomDescriptions'])) {
                    $room = $edit['division'] ?? $edit['roomId'] ?? null;
                    if (isset($edit['update'])) $room = null;
                    if ((is_int($room) || is_string($room)) && !AirbnbPackage::individual((string)$room) && !empty($byRoom[$room])) {
                        $edit['caption'] = $byRoom[$room];
                    }
                    if (is_array($edit)) self::checkLength($edit);
                }
                $text = $this->text($edit);
                $decision = $photo['disposition'] ?? null;
                if (($edit['disposition'] ?? null) !== $decision ||
                    ($decision === 'airbnb' && !isset($edit['roomId']))) {
                    throw new BadRequestHttpException('Confirm the decision and allocate Airbnb photos to a room or Other.');
                }
                $master = $this->read($zip, $photo['enhanced']);
                $hash = hash('sha256', $master);
                $existing = $current[$hash] ?? null;
                if (isset($edit['update'])) {
                    if (in_array($existing['id'] ?? null, array_column($changes, 'id'), true)) {
                        throw new BadRequestHttpException('Repeated update for the same image.');
                    }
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
                    if (isset($edit['roomId']) || ($division !== '' && $division !== 'Exterior' && !in_array($division, $allowed, true))) {
                        throw new BadRequestHttpException('Choose a currently enabled condo amenity or leave the photo unassigned.');
                    }
                    $text['division'] = $existing ? $existing['division'] : $division;
                    if (!$existing && $division === 'Other' && isset($photo['tag'])) $text['tag'] = $photo['tag'];
                }
                if ($existing) {
                    unset($text['captionEs'], $text['altEs']);
                    $id = $existing['id'];
                    ++$updated;
                } else {
                    $id = $this->gallery->upload($type, $owner, $actor, $master, $edit['roomId'] ?? null, $photo['originalFilename']);
                    ++$count;
                }
                if (isset($photo['replaces'])) $replacements[$photo['replaces']] = $id;
                $labels = $existing['labels'] ?? [];
                if ($decision === 'airbnb') {
                    $labels[] = 'Airbnb';
                    UnitPictures::appendChannel($this->files, $owner, 'Airbnb', $id);
                }
                $this->gallery->change($type, $owner, $actor, $id, ['action'=>'edit','labels'=>$labels] + $text);
                $archive = $decision === 'archive' ||
                    (!$existing && $type === 'condo' && $workflow && ($photo['recommendation']['decision'] ?? '') === 'archive');
                if (($edit['archive'] ?? false) !== (bool) $archive) {
                    throw new BadRequestHttpException('Review the archive selection again.');
                }
                if ($type === 'condo' && !$existing && !$archive && $division === 'Exterior') $enableExterior = true;
                if ($archive) {
                    $this->gallery->change($type, $owner, $actor, $id, ['action'=>'archive']);
                }
                if (isset($photo['recommendation'])) {
                    $this->files->db->executeStatement('REPLACE INTO photo_guide VALUES (?,?)',
                        [$id, json_encode($photo['recommendation'], JSON_THROW_ON_ERROR)]);
                }
            }
            if ((!$count && !$updated && !$descriptions && !$changes && !$pictures) || $count + $updated !== count($request['selected'])) {
                throw new BadRequestHttpException('Invalid photo selection.');
            }
            if ($changes) {
                if ($type === 'unit') {
                    $groups = ['add'=>[], 'remove'=>[]];
                    if (!empty($workflow['gallery']['full'])) {
                        $existingById = array_column($view['active'], null, 'id');
                        $destinations = ['Other'=>'other'];
                        foreach ($this->files->db->fetchAllAssociative('SELECT * FROM unit_room WHERE unit_id=? AND active=1', [$owner]) as $room) {
                            $name = match (true) {
                                $room['type']==='bedroom' => 'Bedroom '.$room['sequence'],
                                $room['type']==='studio' && $room['custom_name']==='' => 'Sleeping Area',
                                default => $room['display_name'],
                            };
                            if (array_key_exists($name, $destinations)) throw new BadRequestHttpException('Resolve duplicate room names first.');
                            $destinations[$name] = (int) $room['id'];
                        }
                    }
                    foreach ($changes as $change) {
                        if ($change['text']) {
                            $id = $change['id'];
                            $original = $existingById[$id];
                            $name = $change['room'];
                            if (!isset($destinations[$name])) throw new BadRequestHttpException('Check the configured room for '.$name);
                            $this->gallery->change('unit', $owner, $actor, $id, $change['text'] + [
                                'action'=>'edit','labels'=>$original['labels'],'roomId'=>$destinations[$name],
                            ]);
                        }
                        $groups[$change['decision'] === 'airbnb' ? 'add' : 'remove'][] = $change['id'];
                    }
                    $currentView = $pictures->view($owner, $condoId);
                    foreach ($groups as $operation=>$ids) {
                        if (!$ids) continue;
                        $currentView = $pictures->update($owner, $condoId, $actor, [
                            'revision'=>$currentView['revision'], 'ids'=>$ids, 'action'=>'bulk', $operation=>['Airbnb'],
                        ]);
                    }
                    foreach ($changes as $change) {
                        if ($change['decision'] === 'archive') {
                            $this->gallery->change('unit', $owner, $actor, $change['id'], ['action'=>'archive']);
                        }
                    }
                } else {
                    $this->applyChanges($changes, $view, $owner, $actor);
                }
                $updated += count($changes);
            }
            if ($type === 'condo') $shared->propagate($owner, $view, $listings, $replacements);
            if ($pictures) {
                $this->applyGallery($pictures, $owner, $condoId, $actor, $workflow['gallery']);
            }
            return ['imported'=>$count] + ($updated ? ['updated'=>$updated] : []);
        };
        $result = $type === 'unit' && $shared
            ? $shared->writeUnit($owner, $condoId, $import)
            : $this->files->write($import, $type === 'condo' ? $saveExterior : null);
        return $profile ? $result + ['amenityProfile'=>$profile] : $result;
    }

    // The package may reference only photos in the exact gallery that was exported.
    private function applyGallery(UnitPictures $pictures, int $unit, ?int $condo, int $actor, array $gallery): void
    {
        $view = $pictures->view($unit, $condo);
        $shared = AirbnbPackage::sharedIds($view);
        $selected = $view['channels']['Airbnb']['order'];
        $private = array_diff(AirbnbPackage::ids($view, false), $shared);
        $hashes = $this->files->db->fetchAllKeyValue("SELECT o.checksum,p.id FROM photos p JOIN objects o ON p.id=o.file_id
            WHERE p.owner_type='unit' AND p.owner_id=? AND p.archived=0 AND o.variant='original'", [$unit]);
        $resolve = static fn ($ref) => str_starts_with($ref, 'new:') ? ($hashes[substr($ref, 4)] ?? '') : $ref;
        $ordered = array_map($resolve, $gallery['private']);
        $lead = array_map($resolve, $gallery['firstFive']);
        $all = array_merge($ordered, $shared);
        if ($shared !== $gallery['shared'] || count($ordered) !== count($private) || array_diff($private, $ordered)
            || count($lead) !== min(5, count($all)) || count(array_unique($lead)) !== count($lead) || array_diff($lead, $all)) {
            throw new BadRequestHttpException('Gallery changed. Check the selected photos and earlier batches or refresh the Unit Brief.');
        }
        // Preserve any pending labels on unassigned photos outside the exportable gallery.
        $other = array_column(array_filter($view['active'], static fn ($p) =>
            strtolower(trim($p['division'] ?? '')) === 'other'), 'id');
        // Pin the cover separately so a later cover change restores its walkthrough position.
        $pinned = (array_key_exists('coverLayer', $gallery) || isset($gallery['update'])) && $lead;
        $featured = $pinned ? array_slice($lead, 1) : $lead;
        $rest = array_diff($all, $featured);
        $ids = array_merge($featured, array_diff($rest, $other), array_intersect($rest, $other), array_diff($selected, $all));
        $updated = $pictures->update($unit, $condo, $actor, ['action'=>'airbnbSelection','revision'=>$view['revision'],'ids'=>$ids]);
        if ($pinned) {
            $pictures->update($unit, $condo, $actor, ['action'=>'cover','channel'=>'Airbnb',
                'revision'=>$updated['revision'],'ids'=>[$lead[0]]]);
        }
    }

    private function changes(array $workflow, array $view): array
    {
        if (isset($workflow['unitUpdate'])) {
            $update = $workflow['unitUpdate'];
            if ($update['revision'] !== $view['revision']) {
                throw new \Symfony\Component\HttpKernel\Exception\ConflictHttpException('Download a fresh Unit Brief.');
            }
            $active = array_column($view['active'], null, 'id');
            $result = [];
            $full = !empty($workflow['gallery']['full']);
            foreach ($update['decisions'] as $item) {
                $id = $item['id'] ?? null;
                $decision = $item['decision'] ?? null;
                $photo = is_string($id) ? ($active[$id] ?? null) : null;
                if (!$photo || $photo['type'] !== 'unit' || isset($result[$id])
                    || !in_array($decision, ['airbnb','keep','archive'], true)
                    || (!$full && $decision === 'airbnb' && in_array(strtolower(trim($photo['division'] ?? '')), ['', 'unassigned','archived'], true))) {
                    throw new BadRequestHttpException('Check the existing unit photo decisions.');
                }
                $result[$id] = ['id'=>$id, 'decision'=>$decision, 'filename'=>$photo['originalFilename'] ?? $id,
                    'from'=>$photo['division'], 'room'=>$photo['division'], 'text'=>[],
                    'action'=>match ($decision) {
                        'archive'=>'Archive', 'keep'=>'Remove Airbnb label', 'airbnb'=>'Add Airbnb label',
                    }];
                if ($full) {
                    foreach (['room'=>100,'caption'=>250,'alt'=>250] as $key=>$limit) {
                        if (!is_string($item[$key] ?? null) || !trim($item[$key]) || mb_strlen($item[$key]) > $limit) {
                            throw new BadRequestHttpException('Review the allocation and descriptions of each existing photo.');
                        }
                    }
                    $result[$id]['room'] = $item['room'];
                    $result[$id]['text'] = ['caption'=>$item['caption'], 'alt'=>$item['alt']];
                    $result[$id]['action'] = 'Reassess · '.$decision;
                }
            }
            if ($full && count($result) !== count(array_filter($active, fn ($p) => $p['type']==='unit'))) {
                throw new BadRequestHttpException('Review every active unit photo.');
            }
            return array_values($result);
        }
        if (!isset($workflow['baseRevision'])) {
            return [];
        }
        if ($workflow['baseRevision'] !== $view['revision']) {
            throw new \Symfony\Component\HttpKernel\Exception\ConflictHttpException('Download a fresh condo brief.');
        }
        $active = array_column($view['active'], null, 'id');
        $archive = array_column($view['archive'], null, 'id');
        $result = [];
        foreach ($workflow['changes'] as $item) {
            $id = $item['id'] ?? null;
            $rec = $item['recommendation'] ?? null;
            $room = $item['room'] ?? '';
            if (is_string($room)) {
                $item['tag'] ??= CondoAmenities::photoTag($room);
                $room = CondoAmenities::photoArea($room);
            }
            if (!is_string($id) || isset($result[$id]) || !isset(($active + $archive)[$id])
                || !array_key_exists('room', $item) || !is_string($room)
                || ($room !== '' && $room !== 'Other' && $room !== 'Exterior' && !isset($view['enabledAmenities'][$room]))
                || !in_array($rec['decision'] ?? null, ['use','archive'], true)
                || !is_int($rec['order'] ?? null) || $rec['order'] < 1
                || !is_string($rec['reason'] ?? null) || mb_strlen($rec['reason']) > 500) {
                throw new BadRequestHttpException('Check existing condo photo IDs, areas and decisions.');
            }
            $old = $active[$id] ?? $archive[$id];
            $archived = isset($archive[$id]);
            $toArchive = $rec['decision'] === 'archive';
            if ($archived && $toArchive) {
                throw new BadRequestHttpException('Leave archived photos unchanged or restore them.');
            }
            $text = [];
            if (isset($item['tag']) && $room === 'Other') $text['tag'] = $item['tag'];
            if (isset($workflow['roomDescriptions'])) self::checkLength($item);
            foreach (['caption'=>1000,'alt'=>250] as $key=>$limit) {
                if (array_key_exists($key, $item)) {
                    if (!is_string($item[$key]) || !trim($item[$key]) || mb_strlen($item[$key]) > $limit) {
                        throw new BadRequestHttpException('Check the changed photo text.');
                    }
                    $text[$key] = trim($item[$key]);
                }
            }
            $result[$id] = [
                'id'=>$id, 'filename'=>$old['originalFilename'] ?: $id, 'from'=>$old['division'], 'room'=>$room,
                'action'=>$archived ? 'Restore' : ($toArchive ? 'Archive' : ($room !== $old['division'] ? 'Move' : 'Update')),
                'usage'=>count($view['usage'][$id] ?? []), 'text'=>$text,
                'replacement'=>$workflow['replacements'][$id] ?? null,
                'covers'=>count(array_filter($view['usage'][$id] ?? [], static fn ($channels) => ($channels['Airbnb'] ?? '') === 'cover')),
                'recommendation'=>array_intersect_key($rec, array_flip(['decision','order','reason'])),
            ];
        }
        foreach ($workflow['replacements'] ?? [] as $id=>$filename) {
            if (($result[$id]['action'] ?? null) !== 'Archive') {
                throw new BadRequestHttpException('A replacement must archive an active photo in this condo.');
            }
        }
        return array_values($result);
    }

    private function applyChanges(array $changes, array $view, int $owner, int $actor): void
    {
        $photos = array_column([...$view['active'], ...$view['archive']], null, 'id');
        foreach ($changes as $change) {
            $id = $change['id'];
            $photo = $photos[$id];
            if ($change['action'] === 'Restore') {
                $this->gallery->change('condo', $owner, $actor, $id, ['action'=>'restore']);
            }
            $this->gallery->change('condo', $owner, $actor, $id, ['action'=>'edit','division'=>$change['room']]
                + $change['text'] + array_intersect_key($photo, array_flip(['labels','caption','alt'])));
            if ($change['action'] === 'Archive') {
                $this->gallery->change('condo', $owner, $actor, $id, ['action'=>'archive']);
            }
            $this->files->db->executeStatement('REPLACE INTO photo_guide VALUES (?,?)',
                [$id, json_encode($change['recommendation'], JSON_THROW_ON_ERROR)]);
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
        $workflow = [];
        if (($data['roomDescriptions'] ?? false) === true) {
            if ($version !== 2) throw new BadRequestHttpException('Use version 2 for room descriptions.');
            $workflow['roomDescriptions'] = true;
        }
        if (isset($data['approvedCondo']) || isset($data['neighborhoodOutput'])) {
            if ($type !== 'condo' || ($data['approvedCondo'] ?? null) !== true) {
                throw new BadRequestHttpException('Expected a reviewed condo package.');
            }
            $workflow['approvedCondo'] = true;
            if (array_key_exists('neighborhoodOutput', $data)) {
                $output = $data['neighborhoodOutput'];
                if (!is_string($output) || !trim($output) || mb_strlen($output) > 6000) {
                    throw new BadRequestHttpException('Invalid neighborhood output.');
                }
                $workflow['neighborhoodOutput'] = trim($output);
            }
        }
        foreach (['guestAccess','otherThingsToNote'] as $field) {
            if (!array_key_exists($field, $data)) {
                continue;
            }
            $copy = $data[$field];
            if (!isset($workflow['neighborhoodOutput']) || !is_string($copy) || !trim($copy) || mb_strlen($copy) > 6000) {
                throw new BadRequestHttpException('Check the approved condo content.');
            }
            $workflow[$field] = trim($copy);
        }
        if (array_key_exists('baseRevision', $data) || array_key_exists('changes', $data)) {
            if (!isset($workflow['approvedCondo']) || !is_string($data['baseRevision'] ?? null) || !is_array($data['changes'] ?? null)
                || !array_is_list($data['changes']) || count($data['changes']) > 500) {
                throw new BadRequestHttpException('Invalid condo update.');
            }
            $workflow += ['baseRevision'=>$data['baseRevision'], 'changes'=>$data['changes']];
        }
        if (!in_array($version, [1, 2], true) || !is_array($photos) || !array_is_list($photos) || (!$photos && !isset($data['gallery']) && !isset($workflow['neighborhoodOutput']) && !isset($workflow['baseRevision'])) || count($photos) > 25) {
            throw new BadRequestHttpException('Expected metadata.json version 1 or 2 with 1–25 photos.');
        }
        $other = $type === 'unit' ? 'condo' : 'unit';
        if (($data[$type] ?? null) !== $name || array_key_exists($other, $data) || array_key_exists($other.'Id', $data)
            || ($type === 'condo' && ($version !== 2 || !isset($data['condoId'])))
            || ($data[$type.'Id'] ?? $owner) !== $owner) {
            throw new BadRequestHttpException("This package belongs to a different $type. Check the name and ID.");
        }
        $reviewed = array_key_exists('reviewedUnit', $data);
        if ($reviewed && ($data['reviewedUnit'] !== true || $type !== 'unit' || $version !== 2
            || ($data['unitId'] ?? null) !== $owner)) {
            throw new BadRequestHttpException('Use a reviewed version 2 ZIP for this unit.');
        }
        if ($reviewed && isset($entries['listing.json'])) {
            if ($zip->statName('listing.json')['size'] > 100000) throw new BadRequestHttpException('Listing too large.');
            $workflow['listing'] = AirbnbPackage::listing($this->read($zip, 'listing.json'), $owner);
            unset($entries['listing.json']);
        }
        if (isset($data['gallery'])) {
            if (!$reviewed || !is_array($data['gallery'])) throw new BadRequestHttpException('Invalid gallery.');
            foreach (['private','shared','firstFive'] as $key) {
                $refs = $data['gallery'][$key] ?? null;
                if (!is_array($refs) || !array_is_list($refs) || count(array_filter($refs, 'is_string')) !== count($refs)
                    || count(array_unique($refs)) !== count($refs)) {
                    throw new BadRequestHttpException('Invalid gallery references.');
                }
                $workflow['gallery'][$key] = $refs;
            }
            if (array_key_exists('branded', $data['gallery'])) {
                $branded = $data['gallery']['branded'];
                if (!is_bool($branded)) throw new BadRequestHttpException('Invalid cover setting.');
                $workflow['gallery']['coverLayer'] = null;
                if ($branded) {
                    $layer = $this->read($zip, 'cover/overlay.png');
                    PhotoVariants::coverLayer($layer);
                    $workflow['gallery']['coverLayer'] = base64_encode($layer);
                    unset($entries['cover/overlay.png']);
                    // The rendered proof is not a gallery item. Only the reusable layer follows the cover.
                    if (isset($entries['cover/cover.png'])) {
                        $info = @getimagesizefromstring($this->read($zip, 'cover/cover.png'));
                        if (!$info || $info[2] !== IMAGETYPE_PNG || $info[0]*$info[1] > 32000000) {
                            throw new BadRequestHttpException('Invalid cover proof.');
                        }
                        unset($entries['cover/cover.png']);
                    }
                }
            }
        }
        if (array_key_exists('unitUpdate', $data)) {
            $update = $data['unitUpdate'];
            $full = ($update['mode'] ?? '') === 'full';
            if (!$reviewed || empty($workflow['gallery']['firstFive'])
                || (!$full && (isset($workflow['listing']) || array_key_exists('branded', $data['gallery']))) || !is_string($update['revision'] ?? null)
                || !is_array($update['decisions'] ?? null) || !array_is_list($update['decisions'])
                || count($update['decisions']) > 500) {
                throw new BadRequestHttpException('Use a photo-only update for this unit.');
            }
            if ($full) $workflow['gallery']['full'] = true;
            if (!$full && !empty($data['areas'])) throw new BadRequestHttpException('Keep existing room descriptions.');
            $workflow['unitUpdate'] = $update;
            $workflow['gallery']['update'] = true;
        }
        $replaced = [];
        $paths = $version === 1 ? ['original'=>'originals', 'enhanced'=>'enhanced'] : ['enhanced'=>'enhanced'];
        foreach ($photos as $index=>$photo) {
            if ($type === 'condo' && $workflow && !isset($photo['recommendation'])) {
                throw new BadRequestHttpException('Missing reviewed decision.');
            }
            if (!is_array($photo) || ($reviewed
                ? (!in_array($photo['disposition'] ?? null, ['airbnb','keep','archive'], true) || isset($photo['recommendation']))
                : array_key_exists('disposition', $photo))) {
                throw new BadRequestHttpException('Check the reviewed unit photo decisions.');
            }
            if (isset($workflow['roomDescriptions'])) self::checkLength($photo);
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
            if ($type === 'condo' && is_string($photo['room'] ?? null)) {
                $photos[$index]['tag'] ??= CondoAmenities::photoTag($photo['room']);
                $photos[$index]['room'] = CondoAmenities::photoArea($photo['room']);
            }
            if (isset($photo['replaces'])) {
                $old = $photo['replaces'];
                if ($type !== 'condo' || !isset($workflow['baseRevision']) || !is_string($old)
                    || isset($replaced[$old]) || ($photo['recommendation']['decision'] ?? '') !== 'use') {
                    throw new BadRequestHttpException('Choose one active replacement per archived condo photo.');
                }
                $replaced[$old] = true;
                $workflow['replacements'][$old] = $photo['originalFilename'] ?? '';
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
            if (isset($workflow['roomDescriptions'])) self::checkLength($area);
            $areas[$i] = ['name'=>trim($area['name'])] + Gallery::areaText($area);
        }
        if ($type === 'condo') {
            $areas = array_values(array_filter($areas, static fn ($a) => CondoAmenities::photoArea($a['name']) === $a['name']));
        }
        $batch = $data['batch'] ?? null;
        if ($batch !== null && ($version !== 2 || !is_int($batch['number'] ?? null) || !is_int($batch['total'] ?? null)
            || $batch['total'] < 2 || $batch['total'] > 8 || $batch['number'] < 1 || $batch['number'] > $batch['total'])) {
            throw new BadRequestHttpException('Invalid upload batch.');
        }
        return [$photos, $areas, $workflow, $batch];
    }

    private static function checkLength(array $row): void
    {
        foreach (['caption','alt','description'] as $key) {
            if (is_string($row[$key] ?? null) && mb_strlen(trim($row[$key])) > 250) {
                throw new BadRequestHttpException('Airbnb descriptions must be at most 250 characters.');
            }
        }
    }

    private function text(mixed $row): array
    {
        $text = [];
        foreach (['caption'=>1000, 'alt'=>500, 'captionEs'=>1000, 'altEs'=>500] as $key=>$max) {
            if (str_ends_with($key, 'Es') && !isset($row[$key])) continue;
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
            if (isset($photo['disposition'])) $row['disposition'] = $photo['disposition'];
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
                $english = array_intersect_key($row, ['caption'=>true, 'alt'=>true]);
                $before = array_intersect_key($existing, $english);
                if ($before != $english || (isset($row['recommendation'])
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

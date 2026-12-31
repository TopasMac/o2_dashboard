<?php

namespace App\Service\PropertyPhotos;

use App\Entity\Unit;
use App\Service\Storage\PrivateFiles;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final class SharedGallery
{
    public function __construct(
        private readonly PrivateFiles $files,
        private readonly Gallery $gallery,
        private readonly UnitPictures $pictures,
        private readonly EntityManagerInterface $em,
        private readonly ListingGuideProgress $progress,
    ) {}

    public function read(int $owner): array
    {
        return $this->files->db->transactional(fn () => $this->snapshot($owner));
    }

    public function write(int $owner, array $input, callable $operation): mixed
    {
        return $this->files->write(function () use ($owner, $input, $operation) {
            // Serialize local writers before checking the state seen at confirmation.
            $this->files->db->executeStatement('UPDATE photos SET position=position WHERE 0');
            $before = $this->snapshot($owner);
            if (($input['revision'] ?? null) !== $before['revision']) {
                throw new ConflictHttpException('Shared gallery changed. Reload before saving.');
            }
            $listings = $this->listings($before, $owner);
            $result = $operation();
            $this->propagate($owner, $before, $listings);
            return $result;
        });
    }

    // Capture the old order including implicit selections, before any photo is archived.
    public function listings(array $view, int $owner): array
    {
        $listings = [];
        foreach ($view['linkedUnits'] as $id=>$name) {
            $snapshot = $this->pictures->view($id, $owner);
            $listings[$id] = $snapshot['channels']['Airbnb'] + ['tour'=>AirbnbPackage::ids($snapshot, false)];
        }
        return $listings;
    }

    // Track the final unit selection once, including multi-step ZIP imports.
    public function writeUnit(int $unit, ?int $condo, callable $operation): mixed
    {
        $tour = $old = $new = [];
        return $this->files->write(function () use ($unit, $condo, $operation, &$tour, &$old, &$new) {
            $this->files->db->executeStatement('UPDATE photos SET position=position WHERE 0');
            $before = $this->pictures->view($unit, $condo);
            $result = $operation();
            $after = $this->pictures->view($unit, $condo);
            $tour = AirbnbPackage::ids($before, false);
            $old = self::descriptions($before['active'], $before['areas'], true);
            $new = self::descriptions($after['active'], $after['areas'], true);
            return $result;
        }, function () use ($unit, &$tour, &$old, &$new) {
            $this->progress->galleryChanged($unit, $tour, [], $old, $new);
        });
    }

    private static function descriptions(array $photos, array $areas, bool $unit = false): array
    {
        $description = array_column($areas, 'description', 'key');
        $result = [];
        foreach ($photos as $p) {
            if ($unit && $p['type'] !== 'unit') continue;
            $room = $unit ? $p['roomId'] : $p['division'];
            $caption = AirbnbPackage::individual($p['division']) ? '' : trim($description[$room] ?? '');
            $result[$p['id']] = [[$room, $caption ?: $p['caption']], $p['alt']];
        }
        return $result;
    }

    public function propagate(int $owner, array $before, array $listings, array $replacements = []): void
    {
        $old = self::descriptions($before['active'], $before['areas']);
        $new = self::descriptions($this->gallery->photos('condo', $owner), $this->gallery->areas('condo', $owner));
        if ($old === $new) return;
        $removed = array_diff_key($old, $new);
        $db = $this->files->db;
        foreach ($listings as $unit=>$listing) {
            foreach ($replacements as $from=>$to) {
                if (!isset($removed[$from], $new[$to]) || !in_array($from, $listing['order'], true)) {
                    throw new \Symfony\Component\HttpKernel\Exception\BadRequestHttpException('Review the replacement pair again.');
                }
            }
            if ($replacements) {
                // Preserve the unit's saved positions even for previously implicit shared photos.
                foreach ($listing['order'] as $position=>$id) {
                    if (isset($removed[$id]) && !isset($replacements[$id])) continue;
                    $db->executeStatement('REPLACE INTO picture_channels (unit_id,channel,file_id,position,main) VALUES (?,?,?,?,?)',
                        [$unit, 'Airbnb', $replacements[$id] ?? $id, $position, (int) ($id === $listing['main'])]);
                    if (isset($replacements[$id])) {
                        $db->delete('picture_channels', ['unit_id'=>$unit,'channel'=>'Airbnb','file_id'=>$id]);
                    }
                }
            }
            $changes = [];
            foreach (array_slice($listing['tour'], 0, 5) as $index=>$id) {
                if (!isset($removed[$id])) continue;
                if ($index === 0) {
                    $changes['review:cover'] = true;
                    break;
                }
                if (!isset($replacements[$id])) $changes['review:first'] = true;
            }
            $this->progress->galleryChanged($unit, $listing['tour'], $changes, $old, $new);
        }
    }

    public function pending(int $owner): array
    {
        $rows = $this->em->createQuery('SELECT u.id FROM '.Unit::class.' u WHERE IDENTITY(u.condo) = :owner')
            ->setParameter('owner', $owner)->getArrayResult();
        $result = [];
        foreach ($rows as $row) {
            $unit = (int) $row['id'];
            $checks = $this->progress->read($unit) ?? [];
            $view = $this->pictures->view($unit, $owner);
            $ids = AirbnbPackage::ids($view, false);
            $keys = array_map(static fn ($id) => 'photo:'.$id, $ids);
            $uploaded = [];
            $visual = 0;
            foreach ($checks as $key=>$value) {
                if (preg_match('/^(photo|cover):[a-f0-9]{32}:0$/D', $key)) $uploaded[] = substr($key, 0, -2);
            }
            $branded = array_filter($uploaded, static fn ($k) => str_starts_with($k, 'cover:'));
            if ($branded && $ids) $keys[] = 'cover:'.$ids[0];
            $review = isset($checks['review:cover']) ? 'Cover' : (isset($checks['review:first']) ? 'First 5' : null);
            $count = count(array_diff($uploaded, $keys)) + (int) ($review !== null);
            foreach ($keys as $key) {
                if (!isset($checks[$key.':0'], $checks[$key.':1'])) ++$count;
                if (isset($checks['visual:'.$key])) ++$visual;
            }
            $result[$unit] = ['pending'=>$count,'review'=>$review,'optional'=>$visual];
        }
        return $result;
    }

    private function snapshot(int $owner): array
    {
        $db = $this->files->db;
        $view = CondoAmenities::brief($db, $owner) + [
            'areas'=>$this->gallery->areas('condo', $owner),
            'active'=>$this->gallery->photos('condo', $owner),
            'archive'=>$this->gallery->photos('condo', $owner, true),
            'linkedUnits'=>[], 'usage'=>[],
        ];
        $units = $this->em->createQuery('SELECT u.id, u.unitName AS name FROM '.Unit::class.'
            u WHERE IDENTITY(u.condo) = :owner ORDER BY u.unitName, u.id')
            ->setParameter('owner', $owner)->getArrayResult();
        $versions = [];
        foreach ($units as $unit) {
            $id = (int)$unit['id'];
            $view['linkedUnits'][$id] = $unit['name'];
            if (!$view['active']) continue;
            // Include implicit covers using the same fallback rules as Unit Details.
            $channels = $this->pictures->view($id, $owner)['channels'];
            foreach ($view['active'] as $photo) {
                $view['usage'][$photo['id']][$id]['Airbnb'] = 'selected';
                foreach ($channels as $channel=>$state) {
                    if ($state['main'] === $photo['id']) {
                        $view['usage'][$photo['id']][$id][$channel] = 'cover';
                    }
                }
            }
        }
        // Include dormant selections too. A delete also clears archived and detached references.
        foreach ($db->fetchAllAssociative("SELECT c.* FROM picture_channels c JOIN photos p ON p.id=c.file_id
            WHERE p.owner_type='condo' AND p.owner_id=? ORDER BY c.file_id,c.unit_id,c.channel", [$owner]) as $row) {
            $view['usage'][$row['file_id']][$row['unit_id']][$row['channel']] ??= $row['main'] ? 'saved cover' : 'selected';
            $versions[] = $row;
        }
        $lastEvent = $db->fetchOne("SELECT MAX(e.rowid) FROM file_events e JOIN photos f ON f.id=e.file_id
            WHERE f.owner_type='condo' AND f.owner_id=?", [$owner]);
        $view['revision'] = hash('sha256', json_encode([$view, $versions, $lastEvent], JSON_THROW_ON_ERROR));
        // Let an admin explicitly choose the automatic first cover for the table, too.
        foreach ($view['active'] as $i=>$photo) {
            if (!$photo['cover']) continue;
            $view['active'][$i]['manualCover'] = (bool) $db->fetchOne(
                "SELECT 1 FROM file_events WHERE file_id=? AND action='cover' LIMIT 1", [$photo['id']]
            );
            break;
        }
        return $view;
    }
}

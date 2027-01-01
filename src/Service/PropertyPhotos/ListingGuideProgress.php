<?php

declare(strict_types=1);

namespace App\Service\PropertyPhotos;

use Doctrine\DBAL\Connection;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

final class ListingGuideProgress
{
    public function __construct(private Connection $db) {}

    public function read(int $unit): ?array
    {
        $json = $this->db->fetchOne('SELECT checks_json FROM unit_listing_guide WHERE unit_id = ?', [$unit]);
        return $json === false ? null : json_decode($json, true, 512, JSON_THROW_ON_ERROR);
    }

    public function update(int $unit, array $input): array
    {
        return $this->save($unit, $input);
    }

    // Only the server can supply the exact tour from before a media change.
    public function galleryChanged(int $unit, array $tour, array $changes, array $old, array $new): void
    {
        if (!$tour && !$changes && $old === $new) return;
        $this->save($unit, ['changes'=>$changes], $tour, $old, $new);
    }

    private function descriptionChanges(array $checks, array $old, array $new): array
    {
        $changes = [];
        foreach (array_intersect_key($new, $old) as $id=>[$description, $alt]) {
            foreach (['photo:', 'cover:'] as $prefix) {
                $key = $prefix.$id;
                if ($old[$id][0] !== $description && isset($checks[$key.':1'])) $changes[$key.':1'] = false;
                if ($old[$id][1] !== $alt && isset($checks[$key.':2'])) {
                    $changes[$key.':2'] = false;
                    $changes['visual:'.$key] = true;
                }
            }
        }
        return $changes;
    }

    private function completed(int $unit, array $tour, array $checks): bool
    {
        foreach ($tour as $id) {
            if (empty($checks["photo:$id:0"]) || empty($checks["photo:$id:1"])) return false;
        }
        $cover = 'cover:'.$tour[0];
        $draft = $this->db->fetchOne('SELECT payload FROM airbnb_listing_draft WHERE scope_key = ?', ["cover-$unit"]);
        $branded = ($draft && !empty(json_decode($draft, true, 64, JSON_THROW_ON_ERROR)['layer']))
            || isset($checks[$cover.':0']) || isset($checks[$cover.':1']);
        return !$branded || isset($checks[$cover.':0'], $checks[$cover.':1']);
    }

    private function save(int $unit, array $input, ?array $tour = null, array $old = [], array $new = []): array
    {
        $changes = $input['changes'] ?? null;
        $seed = $input['seed'] ?? false;
        if (!is_bool($seed) || !is_array($changes) || (!$changes && $tour === null) || count($changes) > 5000) {
            throw new BadRequestHttpException('Invalid guide progress.');
        }
        foreach ($changes as $key => $value) {
            if (!is_bool($value) || !preg_match('/^(field:[0-9]|photos:ready|review:(cover|first)|visual:(photo|cover):[a-f0-9]{32}|batch:[a-f0-9]{64}|(cover|photo):[a-f0-9]{32}:[012])$/D', (string) $key)) {
                throw new BadRequestHttpException('Invalid guide task.');
            }
        }
        return $this->db->transactional(function () use ($unit, $changes, $seed, $tour, $old, $new) {
            // Serialize the first insert too. Other admins may have changed unrelated boxes.
            $lock = $this->db->getDatabasePlatform() instanceof \Doctrine\DBAL\Platforms\SqlitePlatform ? '' : ' FOR UPDATE';
            $this->db->fetchOne('SELECT id FROM unit WHERE id = ?'.$lock, [$unit]);
            $previous = $this->read($unit);
            if ($seed && $previous !== null) return $previous;
            if ($previous && $old !== $new) $changes += $this->descriptionChanges($previous, $old, $new);
            if ($tour && $previous && empty($previous['photos:ready']) && $this->completed($unit, $tour, $previous)) {
                $changes['photos:ready'] = true;
            }
            if (!$changes) return $previous ?? [];
            $checks = array_filter($changes + ($previous ?? []));
            foreach ($changes as $key=>$value) {
                if (str_ends_with($key, ':2') && $value) unset($checks['visual:'.substr($key, 0, -2)]);
            }
            $values = ['checks_json' => json_encode($checks, JSON_THROW_ON_ERROR)];
            if ($previous === null) {
                $this->db->insert('unit_listing_guide', ['unit_id' => $unit] + $values);
            } else {
                $this->db->update('unit_listing_guide', $values, ['unit_id' => $unit]);
            }
            return $checks;
        });
    }
}

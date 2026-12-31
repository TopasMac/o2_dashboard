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
        $changes = $input['changes'] ?? null;
        $seed = $input['seed'] ?? false;
        if (!is_bool($seed) || !is_array($changes) || !$changes || count($changes) > 5000) {
            throw new BadRequestHttpException('Invalid guide progress.');
        }
        foreach ($changes as $key => $value) {
            if (!is_bool($value) || !preg_match('/^(field:[0-8]|photos:ready|review:(cover|first)|visual:(photo|cover):[a-f0-9]{32}|batch:[a-f0-9]{64}|(cover|photo):[a-f0-9]{32}:[012])$/D', (string) $key)) {
                throw new BadRequestHttpException('Invalid guide task.');
            }
        }
        return $this->db->transactional(function () use ($unit, $changes, $seed) {
            // Serialize the first insert too. Other admins may have changed unrelated boxes.
            $lock = $this->db->getDatabasePlatform() instanceof \Doctrine\DBAL\Platforms\SqlitePlatform ? '' : ' FOR UPDATE';
            $this->db->fetchOne('SELECT id FROM unit WHERE id = ?'.$lock, [$unit]);
            $previous = $this->read($unit);
            if ($seed && $previous !== null) return $previous;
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

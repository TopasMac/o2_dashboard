<?php

declare(strict_types=1);

namespace App\Service\PropertyPhotos;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final class ListingDrafts
{
    public function __construct(private Connection $db) {}

    private function scopes(?int $unit, ?int $condo): array
    {
        $keys = ['global', 'manual', 'rules', 'check-in-templates'];
        if ($condo) array_push($keys, "condo-$condo", "quiet-hours-$condo");
        if ($unit) array_push($keys, "unit-$unit", "listing-$unit", "pricing-$unit", "hausin-$unit", "cover-$unit", "checklist:$unit",
            "arrival-times-$unit", "arrival-copy-$unit-".($condo ?? 'standalone'));
        return $keys;
    }

    public function read(?int $unit, ?int $condo): array
    {
        $rows = $this->db->fetchAllAssociative('SELECT * FROM airbnb_listing_draft WHERE scope_key IN (?)',
            [$this->scopes($unit, $condo)], [\Doctrine\DBAL\ArrayParameterType::STRING]);
        $result = [];
        foreach ($rows as $row) {
            $result[$row['scope_key']] = ['revision'=>(int) $row['revision'],
                'value'=>json_decode($row['payload'], false, 64, JSON_THROW_ON_ERROR)];
        }
        return $result;
    }

    public function save(?int $unit, ?int $condo, array $input): int
    {
        $key = $input['scope'] ?? null;
        $rev = $input['revision'] ?? null;
        $value = $input['value'] ?? null;
        if (!in_array($key, $this->scopes($unit, $condo), true) || !is_int($rev) || $rev < 0
            || !is_array($value) || ($value && array_is_list($value))) {
            throw new BadRequestHttpException('Invalid listing draft.');
        }
        if (str_starts_with($key, 'pricing-') || str_starts_with($key, 'hausin-')) {
            $url = $value['url'] ?? null;
            if (count($value) !== 1 || !is_string($url) || ($url !== '' && (strlen($url) > 2048
                || !filter_var($url, FILTER_VALIDATE_URL) || strtolower((string) parse_url($url, PHP_URL_SCHEME)) !== 'https'
                || parse_url($url, PHP_URL_USER) !== null || str_contains($url, '\\')))) {
                throw new BadRequestHttpException('Enter a valid HTTPS URL without login credentials.');
            }
        }
        // A reviewed plain cover explicitly clears a previous overlay.
        if (str_starts_with($key, 'cover-') && $value === ['layer'=>null]) $value = [];
        if (str_starts_with($key, 'cover-') && $value) {
            $bytes = is_string($value['layer'] ?? null) ? base64_decode($value['layer'], true) : false;
            if (!$bytes || count($value) !== 1) throw new BadRequestHttpException('Invalid artwork.');
            PhotoVariants::coverLayer($bytes);
        }
        $json = json_encode((object) $value, JSON_THROW_ON_ERROR, 64);
        if (strlen($json) > 2097152) throw new BadRequestHttpException('Listing draft too large.');
        try {
            if (!$rev) {
                $this->db->insert('airbnb_listing_draft', ['scope_key'=>$key, 'revision'=>1, 'payload'=>$json]);
                return 1;
            }
            if ($this->db->update('airbnb_listing_draft', ['payload'=>$json,'revision'=>$rev+1],
                ['scope_key'=>$key,'revision'=>$rev])) return $rev+1;
        } catch (UniqueConstraintViolationException) {
            // Another administrator saved the first version.
        }
        throw new ConflictHttpException('Listing content changed. Reload before editing.');
    }
}

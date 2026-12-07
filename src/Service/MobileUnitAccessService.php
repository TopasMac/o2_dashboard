<?php

namespace App\Service;

use Doctrine\DBAL\Connection;

final class MobileUnitAccessService
{
    public const VISIBLE_STATUSES = ['active', 'onboarding'];

    public function __construct(private Connection $conn)
    {
    }

    /**
     * Operational access details for Active and Onboarding units.
     * A null city returns both operational cities.
     *
     * @return list<array<string, mixed>>
     */
    public function list(?string $city, bool $optionsOnly = false, ?int $unitId = null): array
    {
        $sql = 'SELECT u.id AS id, u.unit_name AS unit_name, u.city AS city';
        if (!$optionsOnly) {
            $sql .= <<<'SQL'
,
       u.status AS status,
       u.unit_number AS unit_number,
       u.unit_floor AS unit_floor,
       u.access_type AS access_type,
       u.access_code AS access_code,
       u.wifi_name AS wifi_name,
       u.wifi_password AS wifi_password,
       c.condo_name AS condo_name,
       c.door_code AS condo_door_code,
       c.google_maps AS condo_google_maps
SQL;
        }
        $sql .= ' FROM unit u';
        if (!$optionsOnly) {
            $sql .= ' LEFT JOIN condo c ON c.id = u.condo_id';
        }
        $sql .= <<<'SQL'
 WHERE LOWER(u.status) IN (:statuses)
  AND u.date_ended IS NULL
  AND u.city IN (:cities)
SQL;
        $cities = $city !== null ? [$city] : ['Playa del Carmen', 'Tulum'];
        if ($city !== null && !in_array($city, ['Playa del Carmen', 'Tulum'], true)) {
            return [];
        }
        $params = ['statuses' => self::VISIBLE_STATUSES, 'cities' => $cities];
        if ($unitId !== null) {
            $sql .= ' AND u.id = :unitId';
            $params['unitId'] = $unitId;
        }
        $sql .= "\nORDER BY u.unit_name ASC";

        return $this->conn->executeQuery(
            $sql,
            $params,
            ['statuses' => Connection::PARAM_STR_ARRAY, 'cities' => Connection::PARAM_STR_ARRAY],
        )->fetchAllAssociative();
    }
}

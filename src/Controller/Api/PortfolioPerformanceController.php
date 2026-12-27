<?php

namespace App\Controller\Api;

use App\Service\PropertyPhotos\LayoutProjection;
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[\Symfony\Component\HttpKernel\Attribute\AsController]
final class PortfolioPerformanceController
{
    public function __construct(private readonly ?LayoutProjection $layouts = null) {}

    #[Route('/api/portfolio-performance', methods: ['GET'])]
    #[IsGranted('ROLE_ADMIN')]
    public function __invoke(Connection $db): JsonResponse
    {
        $through = (new \DateTimeImmutable('yesterday', new \DateTimeZone('America/Cancun')))->format('Y-m-d');
        $eligible = "u.status = 'Active' OR (u.status = 'Inactive' AND u.date_ended IS NOT NULL)";
        $units = $db->fetchAllAssociative(<<<SQL
SELECT u.id, u.unit_name AS name, u.city, u.type, UPPER(u.payment_type) AS payment,
       DATE(u.date_started) AS start, DATE(u.date_ended) AS `end`,
       u.cfe AS CFE, u.internet AS Internet, u.water AS Water, u.cfe_period AS cycle
FROM unit u WHERE $eligible ORDER BY u.unit_name
SQL);
        $units = $this->layouts?->projectTypes($units) ?? $units;
        $stays = $db->fetchAllAssociative(<<<SQL
SELECT b.unit_id, DATE(b.check_in) AS arrival, DATE(b.check_out) AS departure,
       CASE WHEN LOWER(TRIM(b.source)) = 'private' THEN 'Private' ELSE 'Airbnb' END AS channel,
       CASE WHEN LOWER(TRIM(b.source)) = 'block' THEN 'block'
            ELSE LOWER(TRIM(COALESCE(b.guest_type,''))) END AS kind,
       b.room_fee AS rate, b.commission_base AS base, b.commission_value AS commission
FROM all_bookings b JOIN unit u ON u.id = b.unit_id
WHERE ($eligible) AND b.check_in < DATE_ADD(:through, INTERVAL 1 DAY)
  AND DATE(b.check_out) > DATE(b.check_in)
  AND LOWER(TRIM(b.status)) IN ('past','ongoing','current','active','upcoming')
  AND LOWER(TRIM(COALESCE(b.guest_type,''))) <> 'hold'
  AND (LOWER(TRIM(b.source)) IN ('airbnb','private','block') OR LOWER(TRIM(b.guest_type)) IN ('block','owner'))
ORDER BY b.check_in, b.id
SQL, ['through' => $through]);
        $bills = $db->fetchAllAssociative(<<<SQL
SELECT t.unit_id, DATE_FORMAT(t.date,'%Y-%m') AS month,
       CASE WHEN LOWER(t.description) LIKE '%cfe%' THEN 'CFE'
            WHEN LOWER(t.description) LIKE '%internet%' THEN 'Internet'
            ELSE 'Water' END AS service, SUM(t.amount) AS amount
FROM unit_transactions t JOIN unit u ON u.id = t.unit_id
WHERE ($eligible) AND t.category_id = 1 AND t.type = 'Gasto' AND t.cost_center = 'Client'
  AND LOWER(t.description) REGEXP 'cfe|internet|aguakan|water'
  AND t.date < DATE_ADD(:through, INTERVAL 1 DAY) AND t.amount IS NOT NULL
GROUP BY 1, 2, 3
SQL, ['through' => $through]);

        $response = new JsonResponse(compact('units', 'stays', 'bills', 'through'));
        $response->headers->set('Cache-Control', 'private, no-store');

        return $response;
    }
}

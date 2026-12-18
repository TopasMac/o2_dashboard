<?php

declare(strict_types=1);

namespace App\Controller\Api;

use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

final class AirbnbReviewsController
{
    #[Route('/api/airbnb-reviews', name: 'api_airbnb_reviews', methods: ['GET'])]
    #[IsGranted('ROLE_ADMIN')]
    public function index(Connection $db): JsonResponse
    {
        $items = $db->fetchAllAssociative(<<<'SQL'
            SELECT r.airbnb_review_id AS id, r.`date` AS published, r.check_out AS checkout,
                   COALESCE(u.unit_name, r.unit_name) AS unit, r.guest_name AS guest, r.rating
            FROM reviews_airbnb_rating r
            LEFT JOIN unit u ON u.id = r.unit_id
            ORDER BY r.`date` DESC, r.airbnb_review_id DESC
            SQL);
        foreach ($items as &$item) {
            $item['rating'] = (int) $item['rating'];
        }
        unset($item);
        return new JsonResponse(['items' => $items], headers: ['Cache-Control' => 'private, no-store']);
    }
}

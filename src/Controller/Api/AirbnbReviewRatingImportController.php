<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Service\AirbnbReviewRatingImporter;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;
use Symfony\Component\ExpressionLanguage\Expression;

class AirbnbReviewRatingImportController extends AbstractController
{
    #[Route('/api/airbnb-review-ratings/import', name: 'api_airbnb_review_ratings_import', methods: ['POST'])]
    #[IsGranted(new Expression("is_granted('ROLE_ADMIN') or is_granted('ROLE_POWER_AUTOMATE')"))]
    public function import(Request $request, AirbnbReviewRatingImporter $importer): JsonResponse
    {
        if ($request->getContentTypeFormat() !== 'json') {
            return new JsonResponse(['status' => 'invalid', 'persisted' => false, 'message' => 'Content-Type must be application/json.'], 415);
        }
        try {
            $decoded = json_decode($request->getContent(), false, 512, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            return new JsonResponse(['status' => 'invalid', 'persisted' => false, 'message' => 'Malformed JSON.'], 400);
        }
        if (!$decoded instanceof \stdClass) {
            return new JsonResponse(['status' => 'invalid', 'persisted' => false, 'message' => 'A JSON object is required.'], 400);
        }
        [$status, $body] = $importer->import((array) $decoded);
        return new JsonResponse($body, $status);
    }
}

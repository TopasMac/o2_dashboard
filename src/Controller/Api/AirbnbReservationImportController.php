<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Service\AirbnbReservationImporter;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;

class AirbnbReservationImportController extends AbstractController
{
    #[Route('/api/airbnb-reservations/import', name: 'api_airbnb_reservations_import', methods: ['POST'])]
    public function import(Request $request, AirbnbReservationImporter $importer): JsonResponse
    {
        if (!$this->isGranted('ROLE_ADMIN') && !$this->isGranted('ROLE_POWER_AUTOMATE')) {
            return new JsonResponse(['status' => 'forbidden', 'persisted' => false], 403);
        }
        if ($request->query->count() > 0) {
            return new JsonResponse(['status' => 'invalid', 'persisted' => false, 'message' => 'Use JSON body fields only, including dryRun.'], 400);
        }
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

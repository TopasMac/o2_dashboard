<?php

namespace App\Controller\Api;

use App\Entity\User;
use App\Service\AlertStateStore;
use App\Service\ServiceAlertIdentity;
use App\Service\ConflictAlertIdentity;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\CurrentUser;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted('ROLE_MANAGER')]
final class AlertStateController extends AbstractController
{
    #[Route('/api/alert-states', name: 'api_alert_states_get', methods: ['GET'])]
    public function index(#[CurrentUser] User $user, AlertStateStore $store): JsonResponse
    {
        return $this->response($user, $store);
    }

    #[Route('/api/alert-states', name: 'api_alert_states_mark', methods: ['POST'])]
    public function mark(Request $request, #[CurrentUser] User $user, AlertStateStore $store): JsonResponse
    {
        $data = json_decode($request->getContent(), true);
        // Never accept an owner supplied by the browser, including during legacy imports.
        if (!is_array($data) || array_diff(array_keys($data), ['keys', 'action'])
            || !in_array($data['action'] ?? null, ['read', 'dismiss'], true)
            || !is_array($data['keys'] ?? null) || !array_is_list($data['keys'])
            || count($data['keys']) < 1 || count($data['keys']) > 200
        ) {
            return new JsonResponse(['error' => 'Expected action read/dismiss and 1–200 occurrence keys.'], 400);
        }
        foreach ($data['keys'] as $key) {
            if (!ServiceAlertIdentity::isValid($key) && !ConflictAlertIdentity::isValid($key)) {
                return new JsonResponse(['error' => 'Unsupported occurrence key.'], 400);
            }
        }
        $store->mark($user->getId(), $data['keys'], $data['action']);
        return $this->response($user, $store);
    }

    private function response(User $user, AlertStateStore $store): JsonResponse
    {
        $response = new JsonResponse(['userId' => $user->getId(), 'states' => (object) $store->forUser($user->getId())]);
        $response->headers->set('Cache-Control', 'private, no-store');
        return $response;
    }
}

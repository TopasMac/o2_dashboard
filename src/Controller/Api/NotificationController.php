<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Entity\User;
use App\Service\{NotificationImporter, NotificationStore};
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\ExpressionLanguage\Expression;
use Symfony\Component\HttpFoundation\{JsonResponse, Request};
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\{CurrentUser, IsGranted};

final class NotificationController extends AbstractController
{
    #[Route('/api/notifications/import', name: 'api_notifications_import', methods: ['POST'])]
    #[IsGranted(new Expression("is_granted('ROLE_ADMIN') or is_granted('ROLE_POWER_AUTOMATE')"))]
    public function import(Request $request, NotificationImporter $importer): JsonResponse
    {
        $body = $this->objectBody($request);
        if ($body instanceof JsonResponse) return $body;
        [$code, $result] = $importer->import($body);
        return $this->response($result, $code);
    }

    #[Route('/api/notifications', name: 'api_notifications_list', methods: ['GET'])]
    #[IsGranted('ROLE_ADMIN')]
    public function index(Request $request, #[CurrentUser] User $user, NotificationStore $store): JsonResponse
    {
        $query = $request->query->all();
        $view = $query['view'] ?? 'active';
        $page = $query['page'] ?? '1';
        $limit = $query['limit'] ?? '25';
        if (array_diff(array_keys($query), ['view', 'page', 'limit']) || !in_array($view, ['active', 'archived'], true)
            || !is_string($page) || !preg_match('/^[1-9][0-9]{0,5}$/D', $page)
            || !is_string($limit) || !preg_match('/^[1-9][0-9]{0,2}$/D', $limit) || (int) $limit > 100) {
            return $this->response(['error' => 'Expected view active/archived, page 1–999999 and limit 1–100.'], 400);
        }
        return $this->response($store->inbox($user->getId(), $view, (int) $page, (int) $limit));
    }

    #[Route('/api/notifications/{id}/inquiry', requirements: ['id'=>'[1-9][0-9]{0,9}'], methods: ['GET'])]
    #[IsGranted('ROLE_ADMIN')]
    public function inquiry(int $id, #[CurrentUser] User $user, NotificationStore $store): JsonResponse
    {
        $details = $store->inquiryDetails($user->getId(), $id, $this->getParameter('kernel.environment'));
        return $details === null ? $this->response(['error'=>'Inquiry unavailable.'], 404) : $this->response($details);
    }

    #[Route('/api/notifications/state', name: 'api_notifications_state', methods: ['POST'])]
    #[IsGranted('ROLE_ADMIN')]
    public function state(Request $request, #[CurrentUser] User $user, NotificationStore $store): JsonResponse
    {
        $body = $this->objectBody($request);
        if ($body instanceof JsonResponse) return $body;
        $ids = $body['ids'] ?? null;
        if (array_diff(array_keys($body), ['ids', 'action']) || !in_array($body['action'] ?? null, ['read', 'unread', 'archive', 'restore'], true)
            || !is_array($ids) || !array_is_list($ids) || count($ids) < 1 || count($ids) > 200) {
            return $this->response(['error' => 'Expected action read/unread/archive/restore and 1–200 integer IDs.'], 400);
        }
        foreach ($ids as $id) {
            if (!is_int($id) || $id < 1 || $id > 2147483647) return $this->response(['error' => 'IDs must be positive integers.'], 400);
        }
        if (!$store->mark($user->getId(), array_values(array_unique($ids)), $body['action'])) {
            return $this->response(['error' => 'One or more notifications are unavailable.'], 404);
        }
        return $this->response(['status' => 'updated']);
    }

    private function objectBody(Request $request): array|JsonResponse
    {
        if ($request->getContentTypeFormat() !== 'json') return $this->response(['error' => 'Content-Type must be application/json.'], 415);
        if (strlen($request->getContent()) > 16384) return $this->response(['error' => 'Request exceeds 16 KiB.'], 413);
        try { $body = json_decode($request->getContent(), false, 32, JSON_THROW_ON_ERROR); }
        catch (\JsonException) { return $this->response(['error' => 'Malformed JSON.'], 400); }
        if (!$body instanceof \stdClass) return $this->response(['error' => 'A JSON object is required.'], 400);
        return (array) $body;
    }

    private function response(array $body, int $code = 200): JsonResponse
    {
        $response = new JsonResponse($body, $code);
        $response->headers->set('Cache-Control', 'private, no-store');
        return $response;
    }
}

<?php

namespace App\Controller\Api;

use App\Repository\UserRepository;
use App\Security\{DeviceLogin, DeviceSessions};
use Lexik\Bundle\JWTAuthenticationBundle\Services\JWTTokenManagerInterface;
use Symfony\Component\HttpFoundation\{JsonResponse, Request};
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

final class DeviceController
{
    public function __construct(private DeviceSessions $sessions, private DeviceLogin $login) {}

    #[Route('/api/device/{action}', requirements: ['action' => 'renew|logout'], methods: ['POST'])]
    public function renew(string $action, Request $request, UserRepository $users, JWTTokenManagerInterface $jwt): JsonResponse
    {
        $kind = $this->login->kind($request);
        [$id, $secret] = $this->login->credentials($request);
        if (!$kind || !preg_match('/^[a-f0-9]{32}$/D', $id) || !preg_match('/^[a-f0-9]{64}$/D', $secret)
            || $request->getPayload()->getString('id') !== $id) {
            return new JsonResponse([], 401);
        }
        if ($action === 'logout') {
            if (!$this->sessions->logout($id, $secret, $kind)) return new JsonResponse([], 401);
            $response = new JsonResponse(['revoked' => true], 200, ['Cache-Control' => 'private, no-store']);
            $this->login->clear($response);
            return $response;
        }
        $uid = $this->sessions->identify($id, $secret, $kind);
        if (!$uid) return new JsonResponse([], 401);
        $user = $users->find($uid);
        if (!$user || !$this->sessions->valid($id, $user, time())) return new JsonResponse([], 401);
        if ($request->getPayload()->get('active') === true) $this->sessions->touch($id, time());
        $response = new JsonResponse(['token' => $jwt->createFromPayload($user, ['sid' => $id])]);
        $this->login->attach($response, $id, $secret);
        return $response;
    }

    #[Route('/api/admin/devices', methods: ['GET'])]
    #[IsGranted('ROLE_ADMIN')]
    public function devices(): JsonResponse
    {
        return new JsonResponse($this->sessions->devices(), 200, ['Cache-Control' => 'no-store, private']);
    }

    #[Route('/api/admin/devices/{id}', requirements: ['id' => '[a-f0-9]{32}'], methods: ['DELETE'])]
    #[IsGranted('ROLE_ADMIN')]
    public function revoke(string $id): JsonResponse
    {
        $this->sessions->revoke($id);
        return new JsonResponse([]);
    }
}

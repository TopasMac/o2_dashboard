<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Entity\User;
use App\Service\MyTaskStore;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\{JsonResponse, Request};
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\{CurrentUser, IsGranted};

#[Route('/api/admin/my-tasks', name: 'my_tasks_')]
#[IsGranted('ROLE_ADMIN')]
final class MyTaskController extends AbstractController
{
    public function __construct(private MyTaskStore $store) {}

    #[Route('', name: 'index', methods: ['GET'])]
    public function index(Request $request, #[CurrentUser] User $user): JsonResponse
    {
        try {
            return $this->response($this->store->listing($user, $request->query->all()));
        } catch (\InvalidArgumentException $e) {
            return $this->response(['error' => $e->getMessage()], 400);
        }
    }

    #[Route('/{id<[1-9][0-9]{0,9}>}', name: 'show', methods: ['GET'])]
    public function show(int $id, #[CurrentUser] User $user): JsonResponse
    {
        return $this->response($this->store->find($user, $id));
    }

    #[Route('', name: 'create', methods: ['POST'])]
    public function create(Request $request, #[CurrentUser] User $user): JsonResponse
    {
        return $this->save($request, $user, null);
    }

    #[Route('/{id<[1-9][0-9]{0,9}>}', name: 'update', methods: ['PATCH'])]
    public function update(int $id, Request $request, #[CurrentUser] User $user): JsonResponse
    {
        return $this->save($request, $user, $id);
    }

    private function save(Request $request, User $user, ?int $id): JsonResponse
    {
        $raw = $request->getContent();
        $input = json_decode($raw, true, 16);
        if (!is_array($input) || !str_starts_with(ltrim($raw), '{')) {
            return $this->response(['error' => 'Expected a JSON object.'], 400);
        }

        try {
            if ($id === null) {
                return $this->response($this->store->create($user, $input), 201);
            }

            return $this->response($this->store->update($user, $id, $input));
        } catch (\InvalidArgumentException $e) {
            return $this->response(['error' => $e->getMessage()], 422);
        }
    }

    private function response(?array $data, int $status = 200): JsonResponse
    {
        return new JsonResponse($data ?? ['error' => 'Task not found.'], $data === null ? 404 : $status,
            ['Cache-Control' => 'private, no-store']);
    }
}

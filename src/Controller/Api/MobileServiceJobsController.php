<?php

namespace App\Controller\Api;

use App\Entity\ServiceJob;
use App\Entity\User;
use App\Service\MobileServiceJobAccess;
use Doctrine\DBAL\LockMode;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Component\Routing\Attribute\Route;

#[Route('/api/mobile/service-jobs', name: 'api_mobile_service_jobs_')]
final class MobileServiceJobsController extends AbstractController
{
    public function __construct(private EntityManagerInterface $em, private MobileServiceJobAccess $access) {}

    private function actor(): User
    {
        $user = $this->getUser();
        if (!$user instanceof User) throw new AccessDeniedHttpException();
        $this->access->assertActor($user);
        return $user;
    }

    #[Route('', name: 'list', methods: ['GET'])]
    public function list(Request $request): JsonResponse
    {
        $actor = $this->actor();
        $value = $request->query->get('date');
        $date = is_string($value) ? \DateTimeImmutable::createFromFormat('!Y-m-d', $value) : false;
        if (!$date || $date->format('Y-m-d') !== $value) throw new BadRequestHttpException('Provide date in YYYY-MM-DD format.');
        $qb = $this->em->createQueryBuilder()
            ->select('job', 'unit', 'condo', 'provider', 'category', 'actor', 'employee')
            ->addSelect('allocation', 'shuttle')
            ->from(ServiceJob::class, 'job')
            ->leftJoin('job.allocations', 'allocation')->leftJoin('job.shuttleAllocations', 'shuttle')
            ->join('job.unit', 'unit')->leftJoin('unit.condo', 'condo')
            ->leftJoin('job.provider', 'provider')->join('job.category', 'category')
            ->leftJoin('job.doneBy', 'actor')->leftJoin('actor.employee', 'employee')
            ->where('job.scheduledDate = :date')->andWhere('job.status <> :cancelled')
            ->setParameter('date', $date, 'date_immutable')->setParameter('cancelled', ServiceJob::CANCELLED);
        if (!$actor->isAdmin()) {
            // Assignment is authoritative, including explicitly assigned jobs outside the cleaning city.
            $qb->andWhere('provider.employee = :employee AND provider.isActive = :active')
                ->setParameter('employee', $actor->getEmployee())->setParameter('active', true);
        } elseif ($city = $request->query->get('city')) {
            if (!in_array($city, ['Tulum', 'Playa del Carmen'], true)) throw new BadRequestHttpException('Unsupported city.');
            $qb->andWhere('unit.city = :city')->setParameter('city', $city);
        }
        $jobs = $qb->orderBy('unit.unitName', 'ASC')->addOrderBy('job.id', 'ASC')->getQuery()->getResult();
        return $this->json(['jobs' => array_map(static fn (ServiceJob $job) => self::row($job, $actor), $jobs)], 200, ['Cache-Control' => 'private, no-store']);
    }

    #[Route('/{id<\d+>}', name: 'update', methods: ['PATCH'])]
    public function update(int $id, Request $request): JsonResponse
    {
        $actor = $this->actor();
        $data = json_decode($request->getContent(), true);
        if (!is_array($data) || array_is_list($data) || array_diff(array_keys($data), ['workerNotes', 'complete', 'reopen'])) {
            throw new BadRequestHttpException('Use only workerNotes, complete or reopen.');
        }
        foreach (['complete', 'reopen'] as $field) {
            if (array_key_exists($field, $data) && !is_bool($data[$field])) {
                throw new BadRequestHttpException('Completion options must be booleans.');
            }
        }
        $complete = $data['complete'] ?? false;
        $reopen = $data['reopen'] ?? false;
        if ($complete && $reopen) throw new BadRequestHttpException('Choose completion or reopening.');
        if ($reopen && !$actor->isAdmin()) throw new AccessDeniedHttpException('Only administrators can reopen jobs.');
        if (array_key_exists('workerNotes', $data) && (!is_string($data['workerNotes']) || mb_strlen($data['workerNotes']) > 10000))
            throw new BadRequestHttpException('Worker notes must be text up to 10000 characters.');

        return $this->em->wrapInTransaction(function () use ($actor, $id, $data, $complete, $reopen): JsonResponse {
            // Shared lock with desktop updates prevents racing completion or reassignment.
            $job = $this->em->find(ServiceJob::class, $id, LockMode::PESSIMISTIC_WRITE);
            if (!$job) throw $this->createNotFoundException('Service Job not found.');
            $this->access->assertJob($actor, $job);
            if ($job->getStatus() === ServiceJob::CANCELLED) throw new ConflictHttpException('Cancelled jobs cannot be updated.');
            if (!$actor->isAdmin()) {
                if (self::closed($job)) throw new ConflictHttpException('Service closed.');
                if ($job->getStatus() === ServiceJob::DONE) {
                    // A completion retry may acknowledge existing work, never replace it.
                    if ($complete && (!isset($data['workerNotes']) || trim($data['workerNotes']) === ($job->getWorkerNotes() ?? ''))) {
                        return $this->json(['job' => self::row($job, $actor)], 200, ['Cache-Control' => 'private, no-store']);
                    }
                    if (array_keys($data) !== ['workerNotes'] || !self::completedBy($job, $actor)) {
                        throw new ConflictHttpException('Completed job cannot be updated.');
                    }
                } elseif (array_keys($data) === ['workerNotes']) {
                    throw new ConflictHttpException('Job is no longer completed.');
                }
            }
            if ($reopen) {
                if ($job->getStatus() !== ServiceJob::DONE) throw new ConflictHttpException('Only completed jobs can be reopened.');
                $job->setStatus(ServiceJob::PENDING);
            }
            if (array_key_exists('workerNotes', $data)) {
                $notes = trim($data['workerNotes']);
                $job->setWorkerNotes($notes === '' ? null : $notes);
            }
            if ($complete) $job->complete($actor);
            $this->em->flush();
            return $this->json(['job' => self::row($job, $actor)], 200, ['Cache-Control' => 'private, no-store']);
        });
    }

    public static function completion(ServiceJob $job): array
    {
        $actor = $job->getDoneBy();
        $name = $actor?->getEmployee()?->getShortName() ?: $actor?->getEmployee()?->getName() ?: $actor?->getName();
        return [
            'doneAt' => $job->getDoneAt()?->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z'),
            'doneBy' => $actor ? ['id' => $actor->getId(), 'isAdmin' => $actor->isAdmin(), 'name' => $actor->isAdmin() ? 'Admin'.($name ? ' · '.$name : '') : ($name ?: 'Empleado')] : null,
            'workerNotes' => $job->getWorkerNotes(),
        ];
    }

    private static function closed(ServiceJob $job): bool
    {
        return !$job->getAllocations()->isEmpty() || !$job->getShuttleAllocations()->isEmpty();
    }

    private static function completedBy(ServiceJob $job, ?User $actor): bool
    {
        return $job->getStatus() === ServiceJob::DONE && $actor?->getId() && $actor->getId() === $job->getDoneBy()?->getId();
    }

    public static function row(ServiceJob $job, ?User $actor = null): array
    {
        $unit = $job->getUnit();
        $condo = $unit->getCondo();
        $closed = self::closed($job);
        return self::completion($job) + [
            'closed' => $closed, 'canEditNotes' => !$closed && self::completedBy($job, $actor),
            'id' => $job->getId(), 'unitId' => $unit->getId(), 'unitName' => $unit->getUnitName(), 'city' => $unit->getCity(),
            'scheduledDate' => $job->getScheduledDate()->format('Y-m-d'), 'description' => $job->getDescription(),
            'instructions' => $job->getNotes(), 'status' => $job->getStatus(),
            'categoryId' => $job->getCategory()->getId(), 'categoryName' => $job->getCategory()->getName(),
            'access' => [
                'condoName' => $condo?->getName(), 'condoDoorCode' => $condo?->getDoorCode(), 'condoGoogleMaps' => $condo?->getGoogleMaps(),
                'unitNumber' => $unit->getUnitNumber(), 'unitFloor' => $unit->getUnitFloor(),
                'accessType' => $unit->getAccessType(), 'accessCode' => $unit->getAccessCode(),
                'wifiName' => $unit->getWifiName(), 'wifiPassword' => $unit->getWifiPassword(),
            ],
        ];
    }
}

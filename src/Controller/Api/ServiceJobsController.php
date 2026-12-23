<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Entity\HKTransactions;
use App\Entity\ServiceJob;
use App\Entity\ShuttleAllocation;
use App\Service\Document\DocumentUploadService;
use App\Service\Document\UploadRequestDTO;
use Symfony\Component\HttpFoundation\File\UploadedFile;
use App\Entity\ServiceProvider;
use App\Entity\TransactionCategory;
use App\Entity\Unit;
use App\Entity\User;
use App\Service\ServiceJobBilling;
use Doctrine\DBAL\LockMode;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;

#[Route('/api/service-jobs', name: 'api_service_jobs_')]
final class ServiceJobsController extends AbstractController
{
    private const CATEGORY_NAMES = ['Mantenimiento', 'Otros', 'Servicios Externos', 'Blancos_extra'];
    private const SHUTTLE_CATEGORY_ID = ServiceJobBilling::SHUTTLE_CATEGORY_ID;
    private const SERVICE_CATEGORY_IDS = [8, self::SHUTTLE_CATEGORY_ID];
    private const ALLOCATION_CATEGORY_NAMES = ['Equipamiento', 'Limpieza_extra', 'Blancos_extra', 'Mantenimiento', 'Otros', 'Servicios Externos'];

    public function __construct(private readonly EntityManagerInterface $em)
    {
    }

    #[Route('', name: 'list', methods: ['GET'])]
    public function list(): JsonResponse
    {
        $jobs = $this->em->createQueryBuilder()
            ->select('job', 'unit', 'condo', 'category', 'provider', 'allocation', 'shuttle', 'posting', 'doc1', 'doc2')
            ->from(ServiceJob::class, 'job')
            ->join('job.unit', 'unit')
            ->leftJoin('unit.condo', 'condo')
            ->join('job.category', 'category')
            ->leftJoin('job.provider', 'provider')
            ->leftJoin('job.allocations', 'allocation')
            ->leftJoin('job.shuttleAllocations', 'shuttle')
            ->leftJoin('shuttle.posting', 'posting')
            ->leftJoin('shuttle.firstDocument', 'doc1')
            ->leftJoin('shuttle.secondDocument', 'doc2')
            ->orderBy('job.scheduledDate', 'ASC')
            ->addOrderBy('job.id', 'ASC')
            ->addOrderBy('allocation.id', 'ASC')
            ->getQuery()
            ->getResult();

        return $this->respond(['jobs' => array_map(self::row(...), $jobs)]);
    }

    #[Route('/{id<\d+>}', name: 'show', methods: ['GET'])]
    public function show(int $id): JsonResponse
    {
        $job = $this->em->find(ServiceJob::class, $id);
        return $job ? $this->respond(['job' => self::row($job)]) : $this->respond(['error' => 'Service job not found.'], 404);
    }

    #[Route('/activity', name: 'activity', methods: ['GET'])]
    public function activity(Request $request): JsonResponse
    {
        $dates = [];
        foreach (['start', 'end'] as $field) {
            $value = $request->query->get($field);
            $date = is_string($value) ? \DateTimeImmutable::createFromFormat('!Y-m-d', $value) : false;
            if (!$date || $date->format('Y-m-d') !== $value) {
                return $this->respond(['error' => 'Provide start and end dates in YYYY-MM-DD format.'], 400);
            }
            $dates[$field] = $date;
        }
        if ($dates['end'] < $dates['start']) {
            return $this->respond(['error' => 'End date must be on or after start date.'], 400);
        }

        $jobs = $this->em->createQueryBuilder()
            ->select('job', 'unit', 'provider', 'category', 'condo')
            ->from(ServiceJob::class, 'job')
            ->join('job.unit', 'unit')
            ->leftJoin('unit.condo', 'condo')
            ->join('job.category', 'category')
            ->leftJoin('job.provider', 'provider')
            ->where('job.scheduledDate BETWEEN :start AND :end')
            ->andWhere('job.status <> :cancelled')
            ->setParameter('start', $dates['start'], 'date_immutable')
            ->setParameter('end', $dates['end'], 'date_immutable')
            ->setParameter('cancelled', ServiceJob::CANCELLED)
            ->orderBy('job.scheduledDate', 'ASC')
            ->addOrderBy('job.id', 'ASC')
            ->getQuery()
            ->getResult();

        return $this->respond(['jobs' => array_map(self::activityRow(...), $jobs)]);
    }

    private static function activityRow(ServiceJob $job): array
    {
        return [
            'googleMaps' => $job->getCategory()->getId() === self::SHUTTLE_CATEGORY_ID ? $job->getUnit()->getCondoGoogleMaps() : null,
            'id' => $job->getId(),
            'scheduledDate' => $job->getScheduledDate()->format('Y-m-d'),
            'unitName' => $job->getUnit()->getUnitName(),
            'unitId' => $job->getUnit()->getId(),
            'providerId' => $job->getProvider()?->getId(),
            'providerArea' => $job->getProvider()?->getArea(),
            'bill_to' => $job->getBillTo(),
            'workerNotes' => $job->getWorkerNotes(),
            'doneAt' => $job->getDoneAt()?->setTimezone(new \DateTimeZone('UTC'))->format(DATE_ATOM),
            'city' => $job->getUnit()->getCity(),
            'description' => $job->getDescription(),
            'notes' => $job->getNotes(),
            'providerName' => $job->getProvider()?->getName(),
            'status' => $job->getStatus(),
            'categoryId' => $job->getCategory()->getId(),
            'categoryName' => $job->getCategory()->getName(),
        ];
    }

    #[Route('/options', name: 'options', methods: ['GET'])]
    public function options(): JsonResponse
    {
        $units = $this->em->createQueryBuilder()
            ->select('unit.id', 'unit.unitName AS name', 'unit.city AS city')
            ->from(Unit::class, 'unit')
            ->where('unit.status = :status')
            ->setParameter('status', 'Active')
            ->orderBy('unit.unitName', 'ASC')
            ->getQuery()
            ->getArrayResult();

        $categories = $this->em->createQueryBuilder()
            ->select('category.id', 'category.name')
            ->from(TransactionCategory::class, 'category')
            ->where('category.name IN (:names) OR category.id IN (:ids)')
            ->setParameter('names', self::CATEGORY_NAMES)
            ->setParameter('ids', self::SERVICE_CATEGORY_IDS)
            ->orderBy('category.name', 'ASC')
            ->getQuery()
            ->getArrayResult();

        // Apply the same exact-name policy as writes, independent of MySQL collation.
        $categories = array_values(array_filter($categories, static fn (array $category): bool =>
            in_array((int) $category['id'], self::SERVICE_CATEGORY_IDS, true) || in_array($category['name'], self::CATEGORY_NAMES, true)
        ));

        $allocationCategories = $this->em->createQueryBuilder()
            ->select('category.id', 'category.name', 'category.type')
            ->from(TransactionCategory::class, 'category')
            ->where('category.name IN (:names) AND category.type IN (:types)')
            ->setParameter('names', self::ALLOCATION_CATEGORY_NAMES)
            ->setParameter('types', ['Gasto', 'Both'])
            ->orderBy('category.name', 'ASC')
            ->getQuery()
            ->getArrayResult();

        $allocationCategories = array_values(array_filter($allocationCategories, static fn (array $category): bool =>
            in_array($category['name'], self::ALLOCATION_CATEGORY_NAMES, true)
        ));

        return $this->respond(['units' => $units, 'categories' => $categories, 'allocationCategories' => $allocationCategories]);
    }

    #[Route('', name: 'create', methods: ['POST'])]
    public function create(Request $request): JsonResponse
    {
        return $this->save($request);
    }

    #[Route('/{id<\d+>}', name: 'update', methods: ['PATCH'])]
    public function update(int $id, Request $request): JsonResponse
    {
        return $this->em->wrapInTransaction(function () use ($id, $request): JsonResponse {
            $job = $this->em->find(ServiceJob::class, $id, LockMode::PESSIMISTIC_WRITE);
            if ($job === null) {
                return $this->respond(['error' => 'Service job not found.'], 404);
            }

            return $this->save($request, $job);
        });
    }

    #[Route('/{id<\d+>}/allocations', name: 'allocation_save', methods: ['PUT'])]
    public function saveAllocation(int $id, Request $request): JsonResponse
    {
        $data = json_decode($request->getContent(), true);
        $date = $data['date'] ?? null;
        $transactionDate = is_string($date) && preg_match('/^[1-9]\d{3}-\d{2}-\d{2}$/D', $date) ? \DateTimeImmutable::createFromFormat('!Y-m-d', $date) : false;
        if (!$transactionDate || $transactionDate->format('Y-m-d') !== $date) {
            return $this->respond(['error' => 'Enter a valid transaction date.'], 400);
        }

        $target = $data['allocationTarget'] ?? null;
        if (!in_array($target, HKTransactions::ALLOCATION_TARGETS, true)) {
            return $this->respond(['error' => 'Choose Client, Owners2, Guest or Housekeepers for Charge to.'], 400);
        }

        $categoryId = filter_var($data['categoryId'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        $category = $categoryId ? $this->em->find(TransactionCategory::class, $categoryId) : null;
        $allocationId = $data['allocationId'] ?? null;
        $shuttleId = is_string($allocationId) && preg_match('/^shuttle-([1-9]\d*)$/D', $allocationId, $matches) ? (int) $matches[1] : null;
        if ($allocationId !== null && !$shuttleId && (!is_int($allocationId) || $allocationId < 1)) {
            return $this->respond(['error' => 'Invalid allocation reference.'], 400);
        }

        $requestKey = $data['requestKey'] ?? null;
        if ($allocationId === null && (!is_string($requestKey) || !preg_match('/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/D', $requestKey))) {
            return $this->respond(['error' => 'A valid allocation request key is required.'], 400);
        }

        $paid = $data['paid'] ?? null;
        if ($paid === null || $paid === '') {
            return $this->respond(['error' => 'Enter a Paid amount.'], 400);
        }

        $charged = $data['charged'] ?? '';
        $explicitCharge = $charged !== '';
        $data['charged'] = $charged === '' ? $paid : $charged;

        foreach (['paid', 'charged'] as $field) {
            $value = $data[$field] ?? null;
            if ((!is_int($value) && !is_float($value) && !is_string($value)) || !preg_match('/^\d{1,8}(?:\.\d{1,2})?$/D', (string) $value)) {
                return $this->respond(['error' => 'Enter valid Paid and Charged amounts, including zero when applicable.'], 400);
            }
        }

        $description = $data['description'] ?? '';
        $notes = $data['notes'] ?? null;
        if (!is_string($description) || ($notes !== null && !is_string($notes))) {
            return $this->respond(['error' => 'Enter a description and use text for comments.'], 400);
        }

        return $this->em->wrapInTransaction(function () use ($id, $shuttleId, $allocationId, $requestKey, $transactionDate, $category, $target, $description, $notes, $data, $explicitCharge): JsonResponse {
            // Serialize saves for this job so a retry can update the same line.
            $job = $this->em->find(ServiceJob::class, $id, LockMode::PESSIMISTIC_WRITE);
            if (!$job) {
                return $this->respond(['error' => 'Service job not found.'], 404);
            }
            if ($job->getStatus() !== ServiceJob::DONE) {
                return $this->respond(['error' => 'Only Done service jobs can be allocated.'], 409);
            }

            if ($job->getCategory()->getId() === self::SHUTTLE_CATEGORY_ID && ($allocationId === null || $shuttleId)) {
                return $this->saveShuttleAllocation($job, $shuttleId, $shuttleId ? null : $requestKey, $transactionDate, $category, $target,
                    trim($description), $notes, (string) $data['paid'], $explicitCharge ? (string) $data['charged'] : null);
            }
            if (trim($description) === '') {
                return $this->respond(['error' => 'Enter a description.'], 400);
            }
            if ($shuttleId || !$category || !in_array($category->getType(), ['Gasto', 'Both'], true) || !in_array($category->getName(), self::ALLOCATION_CATEGORY_NAMES, true)) {
                return $this->respond(['error' => 'Choose a housekeeping expense category.'], 400);
            }
            $lineType = $category->getName() === 'Equipamiento' ? HKTransactions::LINE_EQUIPMENT : HKTransactions::LINE_LABOUR;
            $allocations = $this->em->getRepository(HKTransactions::class);
            if ($allocationId !== null) {
                $transaction = $allocations->findOneBy(['id' => $allocationId, 'serviceJob' => $job]);
                if (!$transaction) {
                    return $this->respond(['error' => 'Allocation not found for this service job.'], 404);
                }
            } else {
                $transaction = $allocations->findOneBy(['serviceJob' => $job, 'allocationRequestKey' => $requestKey]);
                if ($transaction) {
                    return $this->respond(['allocation' => self::allocationRow($transaction)]);
                }
            }

            $unit = $job->getUnit();
            $city = $unit->getCity();
            $nonShuttle = $job->getCategory()->getId() !== self::SHUTTLE_CATEGORY_ID;
            $owners2Centre = ServiceJobBilling::costCentre($city, HKTransactions::ALLOC_OWNERS2);
            if ($nonShuttle && $target === HKTransactions::ALLOC_OWNERS2) {
                if (!in_array($owners2Centre, ['Owners2_Playa', 'Owners2_Tulum'], true)) {
                    return $this->respond(['error' => 'Owners2 allocations require a Playa or Tulum unit.'], 400);
                }
                if (mb_strlen(trim($description)) > 255) {
                    return $this->respond(['error' => 'Enter a description up to 255 characters for the Owners2 expense.'], 400);
                }
            }

            if (!$transaction) {
                $transaction = new HKTransactions();
                $transaction->generateTransactionCode();
                $transaction->setAllocationRequestKey($requestKey);
                $this->em->persist($transaction);
            }

            $transaction->linkServiceJob($job, $lineType);
            $transaction
                ->setUnit($unit)
                ->setCity($city)
                ->setCostCentre(ServiceJobBilling::costCentre($city, $nonShuttle ? HKTransactions::ALLOC_HOUSEKEEPERS : $target))
                ->setDate($transactionDate)
                ->setCategory($category)
                ->setAllocationTarget($target)
                ->setDescription(trim($description))
                ->setNotes($notes)
                ->setPaid((string) $data['paid'])
                ->setCharged((string) $data['charged']);
            if ($nonShuttle) {
                ServiceJobBilling::syncExpense($transaction, $this->em);
            }
            $this->em->flush();

            return $this->respond(['allocation' => self::allocationRow($transaction)]);
        });
    }

    private function saveShuttleAllocation(ServiceJob $job, ?int $shuttleId, ?string $requestKey, \DateTimeImmutable $transactionDate,
        ?TransactionCategory $category, string $target, string $description, ?string $notes, string $paid, ?string $charged): JsonResponse
    {
        if ($category !== $job->getCategory() || mb_strlen($description) > 255
            || !in_array(ServiceJobBilling::costCentre($job->getUnit()->getCity(), 'Owners2'), ['Owners2_Playa', 'Owners2_Tulum'], true)) {
            return $this->respond(['error' => 'Shuttle requires a Playa or Tulum unit, the Shuttle category and a description up to 255 characters.'], 400);
        }
        if ($charged === null) {
            return $this->respond(['error' => 'Enter a Charged amount, including zero when applicable.'], 400);
        }
        $repo = $this->em->getRepository(ShuttleAllocation::class);
        $line = $repo->findOneBy(['job' => $job] + ($shuttleId ? ['id' => $shuttleId] : ['requestKey' => $requestKey]));
        if ($shuttleId && !$line) {
            return $this->respond(['error' => 'Shuttle allocation not found.'], 404);
        }
        if (!$shuttleId && $line) {
            return $this->respond(['allocation' => $line->row()]);
        }
        $line ??= new ShuttleAllocation($job, $requestKey);
        $line->revise($transactionDate, $target, $description, $notes, $paid, $charged);
        $this->em->persist($line);
        $this->em->flush();
        return $this->respond(['allocation' => $line->row()]);
    }

    #[Route('/{id<\d+>}/allocations/{allocationId<\d+>}', name: 'allocation_delete', methods: ['DELETE'])]
    public function deleteAllocation(int $id, int $allocationId): JsonResponse
    {
        return $this->em->wrapInTransaction(function () use ($id, $allocationId): JsonResponse {
            $job = $this->em->find(ServiceJob::class, $id, LockMode::PESSIMISTIC_WRITE);
            $transaction = $job ? $this->em->getRepository(HKTransactions::class)->findOneBy([
                'id' => $allocationId,
                'serviceJob' => $job,
            ]) : null;
            if (!$transaction) {
                return $this->respond(['error' => 'Allocation not found for this service job.'], 404);
            }

            $this->em->lock($transaction, LockMode::PESSIMISTIC_WRITE);
            $this->em->remove($transaction);

            return $this->respond([]);
        });
    }

    #[Route('/{id<\d+>}/allocations/shuttle-{lineId<\d+>}', name: 'shuttle_delete', methods: ['DELETE'])]
    public function deleteShuttle(int $id, int $lineId): JsonResponse
    {
        return $this->em->wrapInTransaction(function () use ($id, $lineId) {
            $job = $this->em->find(ServiceJob::class, $id, LockMode::PESSIMISTIC_WRITE);
            // Document removal callbacks read the file URL after the database row has been deleted.
            $line = $job ? $this->em->createQueryBuilder()
                ->select('line', 'firstDoc', 'secondDoc')->from(ShuttleAllocation::class, 'line')
                ->leftJoin('line.firstDocument', 'firstDoc')->leftJoin('line.secondDocument', 'secondDoc')
                ->where('line.job = :job AND line.id = :id')
                ->setParameter('job', $job)->setParameter('id', $lineId)
                ->getQuery()->getOneOrNullResult() : null;
            if (!$line) {
                return $this->respond(['error' => 'Shuttle allocation not found.'], 404);
            }
            $this->em->remove($line);
            return $this->respond([]);
        });
    }

    #[Route('/{id<\d+>}/allocations/shuttle-{lineId<\d+>}/documents', name: 'shuttle_document', methods: ['POST'])]
    public function uploadShuttleDocument(int $id, int $lineId, Request $request, DocumentUploadService $uploader): JsonResponse
    {
        $file = $request->files->get('file');
        if (!$file instanceof UploadedFile || !$file->isValid() || !in_array($file->getMimeType(), ['application/pdf', 'image/jpeg', 'image/png'], true)) {
            return $this->respond(['error' => 'Choose a PDF, JPEG, or PNG attachment.'], 400);
        }
        return $this->em->wrapInTransaction(function () use ($id, $lineId, $file, $uploader) {
            $job = $this->em->find(ServiceJob::class, $id, LockMode::PESSIMISTIC_WRITE);
            $line = $job ? $this->em->getRepository(ShuttleAllocation::class)->findOneBy(['job' => $job, 'id' => $lineId]) : null;
            if (!$line) return $this->respond(['error' => 'Shuttle allocation not found.'], 404);
            $row = $line->row();
            if ($row['attachmentCount'] >= 2) return $this->respond(['error' => 'Both attachment slots are full.'], 409);
            $document = $uploader->upload(new UploadRequestDTO(unitId: $job->getUnit()->getId(), category: 'Shuttle',
                description: $row['description'], dateForName: new \DateTimeImmutable($row['date']), file: $file,
                originalName: $file->getClientOriginalName(), categoryId: self::SHUTTLE_CATEGORY_ID));
            $line->attach($document);
            return $this->respond(['allocation' => $line->row()], 201);
        });
    }

    private static function allocationRow(HKTransactions $allocation): array
    {
        return [
            'id' => $allocation->getId(),
            'lineType' => $allocation->getAllocationLineType(),
            'attachmentCount' => $allocation->getUnitDocuments()->count(),
            'transactionCode' => $allocation->getTransactionCode(),
            'owners2ExpenseCode' => $allocation->getOwners2ExpenseCode(),
            'date' => $allocation->getDate()?->format('Y-m-d'),
            'categoryId' => $allocation->getCategory()?->getId(),
            'allocationTarget' => $allocation->getAllocationTarget(),
            'costCentre' => $allocation->getCostCentre(),
            'description' => $allocation->getDescription(),
            'notes' => $allocation->getNotes(),
            'paid' => $allocation->getPaid(),
            'charged' => $allocation->getCharged(),
        ];
    }

    private function save(Request $request, ?ServiceJob $job = null): JsonResponse
    {
        $payload = json_decode($request->getContent());
        if (!$payload instanceof \stdClass) {
            return $this->respond(['error' => 'Expected a JSON object.'], 400);
        }

        $existingCategory = $job?->getCategory();
        $data = (array) $payload + [
            'unitId' => $job?->getUnit()->getId(),
            'categoryId' => $existingCategory?->getId(),
            'providerId' => $job?->getProvider()?->getId(),
            'scheduledDate' => $job?->getScheduledDate()->format('Y-m-d'),
            'description' => $job?->getDescription(),
            'status' => $job?->getStatus() ?? ServiceJob::PENDING,
            'notes' => $job?->getNotes(),
            'bill_to' => $job?->getBillTo() ?? ServiceJob::BILL_TO_CLIENT,
        ];

        $unit = is_int($data['unitId']) ? $this->em->find(Unit::class, $data['unitId']) : null;
        if ($unit === null || ($unit->getStatus() !== 'Active' && $unit !== $job?->getUnit())) {
            return $this->respond(['error' => 'Choose an active unit.'], 400);
        }

        if ($job && $unit !== $job->getUnit() && (!$job->getAllocations()->isEmpty() || !$job->getShuttleAllocations()->isEmpty())) {
            return $this->respond(['error' => 'The unit cannot change after allocation.'], 409);
        }

        $category = is_int($data['categoryId']) ? $this->em->find(TransactionCategory::class, $data['categoryId']) : null;
        if ($category === null || (
            $category !== $existingCategory
            && !in_array($category->getId(), self::SERVICE_CATEGORY_IDS, true)
            && !in_array($category->getName(), self::CATEGORY_NAMES, true)
        )) {
            return $this->respond(['error' => 'Choose a service category.'], 400);
        }

        if ($job && $category !== $existingCategory && !$job->getShuttleAllocations()->isEmpty()) {
            return $this->respond(['error' => 'The category cannot change after shuttle allocation.'], 409);
        }

        if ($job && $category !== $existingCategory && $category->getId() === self::SHUTTLE_CATEGORY_ID
            && $job->getAllocations()->exists(static fn ($key, HKTransactions $line) => $line->owners2Expense() !== null)) {
            return $this->respond(['error' => 'Remove the paired Owners2 allocations before changing the job to Shuttle.'], 409);
        }

        $provider = null;
        if ($data['providerId'] !== null) {
            $provider = is_int($data['providerId']) ? $this->em->find(ServiceProvider::class, $data['providerId']) : null;
            $isShuttle = $category->getId() === self::SHUTTLE_CATEGORY_ID;
            $validateAssignment = $provider !== $job?->getProvider()
                || $unit !== $job?->getUnit()
                || ($isShuttle && $category !== $existingCategory);
            if ($provider === null || (!$provider->isActive() && $validateAssignment)) {
                return $this->respond(['error' => 'Choose an active service provider or leave the provider blank.'], 400);
            }
            if ($validateAssignment && $isShuttle && $provider->getOccupation() !== 'Shuttle') {
                return $this->respond(['error' => 'Choose a Shuttle provider or leave the provider blank.'], 400);
            }
            if (!$provider->servesCity($unit->getCity()) && $validateAssignment) {
                return $this->respond(['error' => 'Choose a provider serving the selected unit city or Both.'], 400);
            }
        }

        $date = $data['scheduledDate'];
        if (!is_string($date) || !preg_match('/^[1-9]\d{3}-\d{2}-\d{2}$/D', $date)) {
            return $this->respond(['error' => 'Enter a valid scheduled date.'], 400);
        }
        $scheduledDate = \DateTimeImmutable::createFromFormat('!Y-m-d', $date);
        if (!$scheduledDate || $scheduledDate->format('Y-m-d') !== $date) {
            return $this->respond(['error' => 'Enter a valid scheduled date.'], 400);
        }

        $description = is_string($data['description']) ? trim($data['description']) : '';
        if ($description === '' || mb_strlen($description) > 255) {
            return $this->respond(['error' => 'Enter a description up to 255 characters.'], 400);
        }
        if ($data['notes'] !== null && !is_string($data['notes'])) {
            return $this->respond(['error' => 'Notes must be text.'], 400);
        }
        $notes = trim($data['notes'] ?? '');
        $notes = $notes === '' ? null : $notes;

        if (!is_string($data['status']) || ($job === null && $data['status'] !== ServiceJob::PENDING)) {
            return $this->respond(['error' => 'New jobs must start as Pending.'], 400);
        }
        if (!is_string($data['bill_to']) || !in_array($data['bill_to'], ServiceJob::BILL_TO_CHOICES, true)) {
            return $this->respond(['error' => 'Choose Client, Owners2, Guest or Housekeepers for Bill To.'], 400);
        }

        $creating = $job === null;
        $job ??= new ServiceJob($unit, $category, $scheduledDate, $description, $provider, $notes);
        try {
            if ($data['status'] === ServiceJob::DONE && $job->getStatus() !== ServiceJob::DONE) {
                $actor = $this->getUser();
                if (!$actor instanceof User) throw $this->createAccessDeniedException();
                // Explicit Admin completion uses the same audit fields as mobile.
                if ($job->getStatus() === ServiceJob::CANCELLED) $job->setStatus(ServiceJob::PENDING);
                $job->complete($actor);
            } else {
                $job->setStatus($data['status']);
            }
        } catch (\InvalidArgumentException $exception) {
            return $this->respond(['error' => $exception->getMessage()], 400);
        }

        $job->setBillTo($data['bill_to']);

        if ($creating) {
            $this->em->persist($job);
        } else {
            $job->schedule($unit, $category, $scheduledDate, $description, $provider, $notes);
        }
        $this->em->flush();

        return $this->respond(['job' => self::row($job)], $creating ? 201 : 200);
    }

    private static function row(ServiceJob $job): array
    {
        $unit = $job->getUnit();
        $category = $job->getCategory();
        $provider = $job->getProvider();

        return MobileServiceJobsController::completion($job) + [
            'id' => $job->getId(),
            'unit' => ['id' => $unit->getId(), 'name' => $unit->getUnitName(), 'city' => $unit->getCity(),
                'googleMaps' => $category->getId() === self::SHUTTLE_CATEGORY_ID ? $unit->getCondoGoogleMaps() : null],
            'allocations' => array_values(array_merge(
                $job->getAllocations()->map(self::allocationRow(...))->toArray(),
                $job->getShuttleAllocations()->map(static fn (ShuttleAllocation $line) => $line->row())->toArray(),
            )),
            'category' => ['id' => $category->getId(), 'name' => $category->getName()],
            'provider' => $provider ? ['id' => $provider->getId(), 'name' => $provider->getName(), 'area' => $provider->getArea()] : null,
            'scheduledDate' => $job->getScheduledDate()->format('Y-m-d'),
            'description' => $job->getDescription(),
            'status' => $job->getStatus(),
            'notes' => $job->getNotes(),
            'bill_to' => $job->getBillTo(),
        ];
    }

    private function respond(array $data, int $status = 200): JsonResponse
    {
        return $this->json(['ok' => $status < 400] + $data, $status, ['Cache-Control' => 'private, no-store']);
    }
}

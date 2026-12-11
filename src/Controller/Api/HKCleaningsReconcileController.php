<?php

namespace App\Controller\Api;

use App\Entity\HKCleanings;
use App\Service\HKCleaningDisplayStatus;
use App\Service\HKCleaningManager;
use App\Service\HKReconcileService;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Annotation\Route;

#[Route('/api/hk-reconcile')]
class HKCleaningsReconcileController extends AbstractController
{
    #[Route('', name: 'api_hk_reconcile_list', methods: ['GET'])]
    public function list(Request $request, HKReconcileService $reconcileService): JsonResponse
    {
        $month = (string) $request->query->get('month', '');
        $city  = trim((string) $request->query->get('city', 'Tulum'));
        $citiesParam = trim((string) $request->query->get('cities', ''));

        $cities = $citiesParam !== ''
            ? array_values(array_unique(array_filter(array_map('trim', explode(',', $citiesParam)))))
            : [$city !== '' ? $city : 'Tulum'];

        if ($cities === []) {
            return $this->json(['error' => 'At least one city is required'], 400);
        }

        if ($month === '' || !preg_match('/^\d{4}-\d{2}$/', $month)) {
            return $this->json(['error' => 'Invalid or missing month (YYYY-MM)'], 400);
        }

        try {
            $view = $reconcileService->getMonthView($month, $cities, true);
        } catch (\InvalidArgumentException $e) {
            return $this->json(['error' => $e->getMessage()], 400);
        } catch (\Throwable $e) {
            return $this->json(['error' => 'exception', 'message' => $e->getMessage()], 500);
        }

        return $this->json([
            'ok' => true,
            'month' => $month,
            'city' => count($cities) === 1 ? $cities[0] : null,
            'cities' => $cities,
            // keep payload backward-compatible for the current frontend page:
            // `data` is the table rows.
            'data' => $view['rows'] ?? [],
            // extra month totals for later UI (optional to render now)
            'totals' => $view['totals'] ?? null,
        ]);
    }

    #[Route('/review', name: 'api_hk_reconcile_review', methods: ['GET'])]
    #[\Symfony\Component\Security\Http\Attribute\IsGranted('ROLE_MANAGER')]
    public function review(Request $request, HKReconcileService $reconcileService): JsonResponse
    {
        $month = (string) $request->query->get('month', '');
        $city = (string) $request->query->get('city', '');
        if (!preg_match('/^[1-9]\d{3}-(0[1-9]|1[0-2])$/D', $month)
            || !in_array($city, ['Playa del Carmen', 'Tulum'], true)) {
            return $this->json(['message' => 'Choose a valid month and city.'], 400);
        }
        $view = $reconcileService->getMonthView($month, $city, true);
        return $this->json(['data' => $view['rows']], 200, ['Cache-Control' => 'private, no-store']);
    }

    #[Route('', name: 'api_hk_reconcile_create', methods: ['POST'])]
    public function create(Request $request): JsonResponse
    {
        return $this->json([
            'ok' => false,
            'error' => 'method_not_allowed',
            'message' => 'Create is not supported. Reconcile rows are derived from hk_cleanings. Use PUT /api/hk-reconcile/{hk_cleaning_id} to update costs on hk_cleanings.',
        ], Response::HTTP_METHOD_NOT_ALLOWED);
    }

    #[Route('/{id<\d+>}/status', name: 'api_hk_reconcile_status', methods: ['PUT'])]
    #[\Symfony\Component\Security\Http\Attribute\IsGranted('ROLE_MANAGER')]
    public function changeStatus(int $id, Request $request, EntityManagerInterface $em, \App\Service\HKCleaningCancellation $cancellation, HKCleaningManager $manager): JsonResponse
    {
        $hk = $em->getRepository(HKCleanings::class)->find($id);
        if (!$hk) {
            return $this->json(['message' => 'HK cleaning not found'], 404);
        }
        $input = $request->toArray();
        $choice = $input['status'] ?? '';
        $previous = $input['previous_status'] ?? null;
        $tulum = $hk->getCity() === 'Tulum';
        if (!in_array($choice, ['cancelled', 'pending', 'reported', 'needs_review'], true) && !($tulum && $choice === 'done')) {
            return $this->json(['message' => 'Invalid status'], 400);
        }
        if ($choice === 'cancelled') {
            $cancellation->setCancelled($hk);
        } else {
            // Reopen cancelled work, or explicitly report previously reopened pending work.
            if ((!$tulum || $previous === null) && !in_array($hk->getStatus(), [HKCleanings::STATUS_CANCELLED, HKCleanings::STATUS_PENDING], true)) {
                return $this->json(['message' => 'Cleaning status has changed. Refresh and try again.'], 409);
            }
            $em->wrapInTransaction(function () use ($hk, $choice, $em, $manager, $cancellation, $previous): void {
                $em->refresh($hk, \Doctrine\DBAL\LockMode::PESSIMISTIC_WRITE);
                if ($previous !== null && $hk->getStatus() !== $previous) {
                    throw new \Symfony\Component\HttpKernel\Exception\ConflictHttpException('Cleaning status has changed. Refresh and try again.');
                }
                $this->applyStatus($hk, $choice, $manager, $cancellation);
                $em->flush();
            });
        }
        return $this->json(['ok' => true, 'status' => $hk->getStatus(), 'report_status' => $hk->getReportStatus()]);
    }

    private function applyStatus(HKCleanings $hk, string $choice, HKCleaningManager $manager, \App\Service\HKCleaningCancellation $cancellation): void
    {
        if ($choice === 'cancelled') {
            $cancellation->setCancelled($hk);
            return;
        }
        $cancellation->retainSnapshot($hk);
        $wasDone = $hk->getStatus() === HKCleanings::STATUS_DONE;
        $hk->setReportStatus($choice === 'done' ? 'pending' : $choice);
        if ($choice === 'reported' || $choice === 'done') {
            if (!$wasDone) {
                $manager->completeCleaning($hk, null, $this->getUser() instanceof \App\Entity\User ? $this->getUser() : null, true);
            }
        } elseif (!$wasDone || $choice === 'pending') {
            if ($wasDone) {
                $manager->deleteTransactionForCleaning($hk);
                $hk->setDoneAt(null)->setDoneByEmployee(null)->setDoneByUser(null)->setCompletionRecordedAt(null);
            }
            $hk->setStatus(HKCleanings::STATUS_PENDING);
        }
    }

    #[Route('/{id<\d+>}', name: 'api_hk_reconcile_update', methods: ['PUT'])]
    public function update(int $id, Request $request, EntityManagerInterface $em, HKCleaningManager $cleaningManager): JsonResponse
    {
        $payload = [];
        try {
            $payload = $request->toArray();
        } catch (\Throwable $e) {
            // ignore, keep empty
        }

        /** @var HKCleanings|null $hk */
        $hk = $em->getRepository(HKCleanings::class)->find($id);
        if (!$hk) {
            return $this->json([
                'ok' => false,
                'error' => 'not_found',
                'message' => 'HK cleaning not found',
            ], Response::HTTP_NOT_FOUND);
        }

        if (array_key_exists('row_status', $payload)) {
            $this->denyAccessUnlessGranted('ROLE_MANAGER');
            if (!in_array($payload['row_status'], ['pending', 'done', 'reported', 'needs_review', 'cancelled'], true)) {
                return $this->json(['message' => 'Invalid reconciliation status.'], 400);
            }
            return $em->getConnection()->transactional(function () use ($hk, $payload, $request, $em, $cleaningManager): JsonResponse {
                $em->refresh($hk, \Doctrine\DBAL\LockMode::PESSIMISTIC_WRITE);
                $current = $hk->getStatus() === 'cancelled' ? 'cancelled' :
                    (in_array($hk->getReportStatus(), ['reported', 'needs_review'], true) ? $hk->getReportStatus() : $hk->getStatus());
                if ($current !== ($payload['previous_status'] ?? null)) {
                    return $this->json(['message' => 'This cleaning changed. Reload it before saving.'], 409);
                }
                $payload['report_status'] = match ($payload['row_status']) {
                    'reported', 'needs_review' => $payload['row_status'],
                    'cancelled' => $hk->getReportStatus() ?: 'pending',
                    default => 'pending',
                };
                return $this->saveCosts($hk, $payload, $request, $em, $cleaningManager, false);
            });
        }
        if ($hk->getCity() === 'Tulum' && ($payload['cost_edit'] ?? false) === true) {
            $this->denyAccessUnlessGranted('ROLE_MANAGER');
            return $em->getConnection()->transactional(function () use ($hk, $em, $payload, $request, $cleaningManager): JsonResponse {
                $em->refresh($hk, \Doctrine\DBAL\LockMode::PESSIMISTIC_WRITE);
                return $this->saveCosts($hk, $payload, $request, $em, $cleaningManager, true);
            });
        }
        return $this->saveCosts($hk, $payload, $request, $em, $cleaningManager, false);
    }

    private function saveCosts(HKCleanings $hk, array $payload, Request $request, EntityManagerInterface $em, HKCleaningManager $cleaningManager, bool $tulumCostEdit): JsonResponse
    {
        $id = $hk->getId();
        // Optional guardrails: city/month filters (frontend passes them on the list endpoint; we accept them here too)
        $qCity = (string) $request->query->get('city', '');
        if ($qCity !== '') {
            $hkCity = method_exists($hk, 'getCity') ? (string)($hk->getCity() ?? '') : '';
            if ($hkCity !== '' && strcasecmp($hkCity, $qCity) !== 0) {
                return $this->json([
                    'ok' => false,
                    'error' => 'city_mismatch',
                    'message' => 'Cleaning city does not match requested city',
                    'city' => $hkCity,
                ], 409);
            }
        }

        $qMonth = (string) $request->query->get('month', '');
        if ($qMonth !== '' && preg_match('/^\d{4}-\d{2}$/', $qMonth)) {
            $d = method_exists($hk, 'getCheckoutDate') ? $hk->getCheckoutDate() : null;
            if ($d instanceof \DateTimeInterface) {
                $ym = $d->format('Y-m');
                if ($ym !== $qMonth) {
                    return $this->json([
                        'ok' => false,
                        'error' => 'month_mismatch',
                        'message' => 'Cleaning checkout month does not match requested month',
                        'month' => $ym,
                    ], 409);
                }
            }
        }

        // Keep cancelled/reopened reconciliation details editable without completing the work.
        // Other pending Tulum cleanings retain the existing restriction.
        $status = method_exists($hk, 'getStatus') ? (string)($hk->getStatus() ?? '') : '';
        $isDone = strtolower($status) === 'done';
        if ($status !== '' && !$isDone && $status !== HKCleanings::STATUS_CANCELLED) {
            $allowsPreDone = (isset($payload['row_status']) || $tulumCostEdit || HKCleaningDisplayStatus::appliesToCity($hk->getCity()))
                && strtolower($status) !== HKCleanings::STATUS_CANCELLED;
            if (!$allowsPreDone && $em->getConnection()->fetchOne('SELECT 1 FROM hk_cleanings_reconcile WHERE hk_cleaning_id = ?', [$id]) === false) {
                return $this->json([
                    'ok' => false,
                    'error' => 'invalid_status',
                    'message' => 'Only DONE cleanings can be reconciled',
                    'status' => $status,
                ], 409);
            }
        }

        // Accept field aliases from frontend:
        // - cleaning_cost / real_cleaning_cost
        // - laundry_cost
        // - notes (stored into hk_cleanings_reconcile only)
        $cleaningCost = $payload['cleaning_cost'] ?? ($payload['real_cleaning_cost'] ?? null);
        $laundryCost  = $payload['laundry_cost'] ?? 0; // treat missing as 0
        $notes        = $payload['notes'] ?? null;
        $reportStatus = $payload['report_status'] ?? ($payload['reportStatus'] ?? null);

        // Basic numeric validation (>= 0), accept 0, treat empty/whitespace as 0, accept comma decimals
        $validateMoney = static function ($v): ?string {
            if ($v === null) return null;

            // Normalize strings: trim and allow comma decimals
            if (is_string($v)) {
                $v = trim($v);
                // Some UIs may send the literal strings "null"/"undefined"; treat them as empty.
                $lv = strtolower($v);
                if ($lv === 'null' || $lv === 'undefined') return null;
                if ($v === '') return null;
                $v = str_replace(',', '.', $v);
            }

            if (is_numeric($v)) {
                $n = (float)$v;
                if ($n < 0) return '__NEGATIVE__';
                return number_format($n, 2, '.', '');
            }

            return '__INVALID__';
        };

        $cc = $validateMoney($cleaningCost);
        if ($cc === '__INVALID__' || $cc === '__NEGATIVE__') {
            return $this->json([
                'ok' => false,
                'error' => 'invalid_cleaning_cost',
                'message' => 'cleaning_cost must be a number >= 0',
            ], 400);
        }

        $lc = $validateMoney($laundryCost);
        if ($lc === '__INVALID__' || $lc === '__NEGATIVE__') {
            return $this->json([
                'ok' => false,
                'error' => 'invalid_laundry_cost',
                'message' => 'laundry_cost must be a number >= 0',
            ], 400);
        }

        // Normalize empty values
        if ($cc === null) {
            $cc = '0.00';
        }
        if ($lc === null) {
            $lc = '0.00';
        }

        // Optional report_status validation (pending|reported|needs_review)
        $normalizedReportStatus = null;
        if ($reportStatus !== null && $reportStatus !== '') {
            $rs = strtolower(trim((string)$reportStatus));
            $allowed = ['pending', 'reported', 'needs_review'];
            if (!in_array($rs, $allowed, true)) {
                return $this->json([
                    'ok' => false,
                    'error' => 'invalid_report_status',
                    'message' => 'report_status must be one of: pending, reported, needs_review',
                ], 400);
            }
            $normalizedReportStatus = $rs;
        }

        $completeTulum = false;
        if ($tulumCostEdit) {
            $normalizedReportStatus = $hk->getReportStatus() ?: 'pending';
            $changed = (float) $cc !== (float) $hk->getCleaningCost() || (float) $lc !== (float) $hk->getLaundryCost();
            if ($changed && in_array($status, ['pending', 'done'], true) && $normalizedReportStatus === 'pending') {
                $normalizedReportStatus = 'reported';
                $completeTulum = $status === 'pending';
            }
        }

        if (method_exists($hk, 'setCleaningCost')) {
            $hk->setCleaningCost(isset($payload['row_status']) && $cleaningCost === null ? null : $cc);
        }
        if (method_exists($hk, 'setLaundryCost')) {
            $hk->setLaundryCost(isset($payload['row_status']) && ($payload['laundry_cost'] ?? null) === null ? null : $lc);
        }

        $checkoutForPolicy = method_exists($hk, 'getCheckoutDate') ? $hk->getCheckoutDate() : null;
        $usesNewPolicy = $checkoutForPolicy instanceof \DateTimeInterface
            && $checkoutForPolicy->format('Y-m-d') >= HKCleanings::RECONCILIATION_POLICY_START;

        // Legacy default behavior before the policy cutoff:
        // - Tulum: pending -> reported
        // - If user explicitly sets needs_review, keep it.
        // - If current is needs_review and user didn't change it, do NOT override it.
        // - Playa: handled below (DONE implies reported)
        if (!$usesNewPolicy && $normalizedReportStatus === null && method_exists($hk, 'getCity')) {
            $hkCityLower = strtolower(trim((string)($hk->getCity() ?? '')));
            if ($hkCityLower === 'tulum') {
                $curRs = method_exists($hk, 'getReportStatus') ? strtolower((string)($hk->getReportStatus() ?? '')) : '';

                // Only auto-promote when current is empty/pending/reported.
                // If current is needs_review, keep it.
                if ($curRs === '' || $curRs === 'pending' || $curRs === 'reported') {
                    $normalizedReportStatus = 'reported';
                }
            }
        }
        if ($normalizedReportStatus !== null && method_exists($hk, 'setReportStatus')) {
            $hk->setReportStatus($normalizedReportStatus);
        }
        if (!$usesNewPolicy
            && $normalizedReportStatus === null
            && method_exists($hk, 'setReportStatus')
            && method_exists($hk, 'getCity')
        ) {
            $hkCity = strtolower(trim((string)($hk->getCity() ?? '')));
            if ($hkCity === 'playa del carmen') {
                // For Playa: DONE implies the cleaning has been reported.
                $hk->setReportStatus('reported');
            }
        }

        // Optional: mark reconciled (if fields exist)
        if (method_exists($hk, 'setReconciledAt')) {
            $hk->setReconciledAt(new \DateTimeImmutable());
        }
        if (method_exists($hk, 'setReconciledBy')) {
            $user = method_exists($this, 'getUser') ? $this->getUser() : null;
            if ($user && method_exists($user, 'getUserIdentifier')) {
                $hk->setReconciledBy((string)$user->getUserIdentifier());
            }
        }

        // Reconciliation snapshots need checkout_date to build report_month/service_date.
        $hkCityLower2 = method_exists($hk, 'getCity') ? strtolower(trim((string)($hk->getCity() ?? ''))) : '';
        $checkoutDate = null;
        $isSupportedCity = in_array($hkCityLower2, ['tulum', 'playa del carmen'], true);
        if ($isSupportedCity) {
            $d = $checkoutForPolicy;
            if (!$d instanceof \DateTimeInterface) {
                return $this->json([
                    'ok' => false,
                    'error' => 'missing_checkout_date',
                    'message' => 'checkout_date is required to reconcile a cleaning',
                ], 409);
            }
            $checkoutDate = $d;
        }

        $conn = $em->getConnection();
        $conn->beginTransaction();

        try {
            $em->persist($hk);
            $em->flush();

        // Legacy snapshots were Tulum-only. From the cutoff onward, persist both Tulum and Playa.
        $shouldPersistReconcile = $hkCityLower2 === 'tulum'
            || ($usesNewPolicy && $hkCityLower2 === 'playa del carmen');
        if ($shouldPersistReconcile) {

            $serviceDate = $checkoutDate->format('Y-m-d');
            $reportMonth = $checkoutDate->format('Y-m');

            // Money strings are formatted as "0.00".
            $ccNum = (float)$cc;
            $lcNum = (float)$lc;
            $realNum = null;
            if ($ccNum !== null) {
                $realNum = $ccNum + $lcNum;
            } else {
                // if no cleaning cost provided, still compute from laundry only
                $realNum = $lcNum;
            }

            // UPSERT by hk_cleaning_id
            $conn->executeStatement(
                'INSERT INTO hk_cleanings_reconcile (unit_id, city, report_month, service_date, cleaning_cost, laundry_cost, notes, created_at, updated_at, hk_cleaning_id, real_cleaning_cost)
                 VALUES (:unit_id, :city, :report_month, :service_date, :cleaning_cost, :laundry_cost, :notes, NOW(), NOW(), :hk_cleaning_id, :real_cleaning_cost)
                 ON DUPLICATE KEY UPDATE
                   unit_id = VALUES(unit_id),
                   city = VALUES(city),
                   report_month = VALUES(report_month),
                   service_date = VALUES(service_date),
                   cleaning_cost = VALUES(cleaning_cost),
                   laundry_cost = VALUES(laundry_cost),
                   notes = VALUES(notes),
                   real_cleaning_cost = VALUES(real_cleaning_cost),
                   updated_at = NOW()'
                ,
                [
                    'unit_id' => method_exists($hk, 'getUnit') && $hk->getUnit() ? $hk->getUnit()->getId() : null,
                    'city' => method_exists($hk, 'getCity') ? (string)$hk->getCity() : '',
                    'report_month' => $reportMonth,
                    'service_date' => $serviceDate,
                    'cleaning_cost' => $ccNum,
                    'laundry_cost' => $lcNum,
                    'notes' => ($notes !== null && $notes !== '' ? trim((string)$notes) : null),
                    'hk_cleaning_id' => $hk->getId(),
                    'real_cleaning_cost' => $realNum,
                ]
            );

            if (!$usesNewPolicy && $hk->getStatus() === HKCleanings::STATUS_DONE) {
                // Preserve the legacy pre-cutoff transaction synchronization.
                $chargedNum = 0.0;
                if (method_exists($hk, 'getO2CollectedFee')) {
                    $chargedNum = (float)($hk->getO2CollectedFee() ?? 0);
                }
                $paidNum = (float)($ccNum ?? 0) + (float)$lcNum;

                $conn->executeStatement(
                    'UPDATE hktransactions
                     SET paid = :paid, charged = :charged
                     WHERE hk_cleaning_id = :hk_cleaning_id',
                    [
                        'paid' => $paidNum,
                        'charged' => $chargedNum,
                        'hk_cleaning_id' => $hk->getId(),
                    ]
                );
            }
        }
            if (isset($payload['row_status'])) {
                if ($payload['previous_status'] !== $payload['row_status']) {
                    $this->applyStatus($hk, $payload['row_status'], $cleaningManager, new \App\Service\HKCleaningCancellation($em));
                }
                if ($payload['note_changed'] ?? false) {
                    $repo = $em->getRepository(\App\Entity\HKCleaningsReconNotes::class);
                    $criteria = ['hkCleaningId' => $id, 'month' => $checkoutDate->format('Y-m'), 'city' => $hk->getCity()];
                    $note = $repo->findOneBy($criteria, ['updatedAt' => 'DESC', 'id' => 'DESC']);
                    if (!$note) {
                        $note = (new \App\Entity\HKCleaningsReconNotes())->setHkCleaningId($id)->setCity($hk->getCity())
                            ->setMonth($criteria['month'])->setUnitId($hk->getUnit()?->getId())
                            ->setItemText(($hk->getUnit()?->getUnitName() ?? 'Unit').' • '.$checkoutDate->format('d-m-Y').' * ('.ucfirst($hk->getCleaningType()).')');
                        $em->persist($note);
                    }
                    $note->setResolution(trim((string) $notes))->touchUpdatedAt();
                }
                $em->flush();
            } elseif (HKCleaningDisplayStatus::shouldCompleteWhenReported($hk->getCity(), $hk->getStatus(), $hk->getReportStatus())) {
                $cleaningManager->completionEmployee($hk);
            }
            if ($completeTulum) {
                $cleaningManager->completeCleaning($hk, null, $this->getUser() instanceof \App\Entity\User ? $this->getUser() : null, true);
            }
            $conn->commit();
        } catch (\Throwable $e) {
            try {
                $conn->rollBack();
            } catch (\Throwable) {
                // ignore rollback errors
            }
            throw $e;
        }

        // Reporting a cleaning means it was performed: complete it explicitly (Admin/Manager action).
        if (!isset($payload['row_status']) && HKCleaningDisplayStatus::shouldCompleteWhenReported($hk->getCity(), $hk->getStatus(), $hk->getReportStatus())) {
            $cleaningManager->completeCleaning($hk, null, $this->getUser() instanceof \App\Entity\User ? $this->getUser() : null, true);
        }

        return $this->json([
            'ok' => true,
            'id' => $id,
            'updated' => [
                'status' => $hk->getStatus(),
                'cleaning_cost' => $hk->getCleaningCost(),
                'laundry_cost' => $hk->getLaundryCost(),
                'notes' => $notes,
                'report_status' => (method_exists($hk, 'getReportStatus') ? $hk->getReportStatus() : ($normalizedReportStatus ?? null)),
            ],
        ]);
    }

    #[Route('/{id<\d+>}', name: 'api_hk_reconcile_delete', methods: ['DELETE'])]
    public function delete(int $id): JsonResponse
    {
        return $this->json([
            'ok' => false,
            'error' => 'method_not_allowed',
            'message' => 'Delete is not supported. Reconcile rows are derived from hk_cleanings.',
        ], Response::HTTP_METHOD_NOT_ALLOWED);
    }
}
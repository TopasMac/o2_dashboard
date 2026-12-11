<?php

namespace App\Controller\Reports;

use App\Service\Reports\DashboardMonthSummaryService;
use App\Service\Reports\HKMonthlySummaryService;
use App\Service\Reports\CleaningResultsService;
use App\Service\Reports\O2MonthlySummaryService;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Annotation\Route;

/**
 * Unified monthly results endpoint with scope.
 *
 * GET /api/reports/monthly-results?year=YYYY&month=M&scope=owners2|hk|all
 * Optional:
 *  - includeBookings=1 (passed to Owners2 service if supported)
 *  - city=Playa del Carmen|Tulum|... (applies to HK only; "All" disables)
 */
class O2MonthlyResultsController extends AbstractController
{
    #[Route('/api/reports/monthly-results', name: 'api_reports_monthly_results', methods: ['GET'])]
    public function monthlyResults(
        Request $request,
        O2MonthlySummaryService $o2Svc,
        HKMonthlySummaryService $hkSvc,
        CleaningResultsService $cleaningResults,
        DashboardMonthSummaryService $dashboard
    ): Response {
        $scope = strtolower((string)($request->query->get('scope') ?? 'owners2'));
        if (!in_array($scope, ['owners2', 'hk', 'all', 'overview'], true)) {
            $scope = 'owners2';
        }

        // year/month parsing (same rules as other controllers)
        $yearParam  = $request->query->get('year');
        $monthParam = $request->query->get('month');

        if ($yearParam !== null && $monthParam !== null && $yearParam !== '' && $monthParam !== '') {
            $year  = (int)$yearParam;
            $month = (int)$monthParam;
            if ($year >= 2000 && $year <= 2100 && $month >= 1 && $month <= 12) {
                $yearOut = $year;
                $monthOut = $month;
            } else {
                $yearOut = null;
                $monthOut = null;
            }
        } else {
            $now = new \DateTimeImmutable('now');
            $yearOut = (int) $now->format('Y');
            $monthOut = (int) $now->format('n');
        }

        $yearMonth = ($yearOut !== null && $monthOut !== null)
            ? sprintf('%04d-%02d', $yearOut, $monthOut)
            : null;

        // Optional filters
        $includeBookings = (string)($request->query->get('includeBookings') ?? '0');
        $includeBookingsBool = in_array($includeBookings, ['1', 'true', 'yes'], true);

        $cityParam  = $request->query->get('city');
        $city = null;
        if ($cityParam !== null && $cityParam !== '' && strtolower((string)$cityParam) !== 'all') {
            $city = (string)$cityParam;
        }

        if ($yearOut === null || $monthOut === null) {
            return $this->json([
                'ok' => true,
                'scope' => $scope,
                'year' => null,
                'month' => null,
                'yearMonth' => null,
                'data' => null,
            ]);
        }

        // Helpers
        $buildHkBlock = function () use ($hkSvc, $cleaningResults, $yearOut, $monthOut, $city, $scope, $yearMonth): array {
            $rows = $hkSvc->getCleaningsByMonth($yearOut, $monthOut, $city, financialResults: true);
            $hrRows = $hkSvc->getHrByMonth($yearOut, $monthOut);
            $hrRowsWithDeductions = $hkSvc->getHrByMonth($yearOut, $monthOut, true);

            $charged = 0.0;
            $paid = 0.0;
            foreach ($rows as $r) {
                $charged += (float)($r['charged'] ?? 0);
                $paid += (float)($r['paid'] ?? 0);
            }

            // Sum ONLY salary and advance for HR cash total
            $hrSalary = 0.0;
            $hrAdvances = 0.0;
            foreach ($hrRows as $r) {
                $type = strtolower((string)($r['type'] ?? ''));
                $amt = (float)($r['amount'] ?? 0);

                if ($type === 'salary') {
                    $hrSalary += $amt;
                } elseif ($type === 'advance') {
                    $hrAdvances += $amt;
                }
            }
            $hrAmount = $hrSalary + $hrAdvances;

            $details = $scope === 'hk' ? [] : null;
            $cleaningTypeTotals = $cleaningResults->getTotalsByType($yearOut, $monthOut, $city, $details);
            $financialTotals = CleaningResultsService::getFinancialTotals($rows, $cleaningTypeTotals, sprintf('%04d-%02d', $yearOut, $monthOut));

            $companyTotals = ['income' => $financialTotals['charged'], 'expenses' => round($financialTotals['paid'] + $hrAmount, 2)];
            if ($scope === 'overview') return ['financialTotals' => $companyTotals];

            $playaBalances = $cleaningResults->getMonth($yearOut, $monthOut, 'Playa del Carmen');
            $tulumBalances = $cleaningResults->getMonth($yearOut, $monthOut, 'Tulum');

            // Legacy expense summary is also consumed by the HR breakdown.
            $playaCharged = $hkSvc->getCompletedCleaningChargesByMonth(
                $yearOut,
                $monthOut,
                'Playa del Carmen'
            );
            $playaLaundry = 0.0;
            $playaExternalHrCost = 0.0;
            foreach ($rows as $r) {
                $rawCity = strtolower(trim((string)($r['city'] ?? '')));
                $isPlaya = ($rawCity !== '' && str_contains($rawCity, 'playa'));

                $catId = (int)($r['category_id'] ?? 0);
                if ($isPlaya) {
                    if ($catId === 14) {
                        $playaLaundry += (float)($r['paid'] ?? 0);
                    }
                }
                if ($catId === 24 && ($r['cost_centre'] ?? '') === 'HK_Playa') {
                    $playaExternalHrCost += (float)($r['paid'] ?? 0);
                }
            }

            $playaFixedHr = 0.0;
            foreach ($hrRowsWithDeductions as $r) {
                $cc = (string)($r['cost_centre'] ?? '');
                $area = (string)($r['area'] ?? '');
                $type = strtolower((string)($r['type'] ?? ''));
                if ($cc === 'HK_Playa' && $area === 'Cleaner' && ($type === 'salary' || $type === 'deduction')) {
                    $playaFixedHr += (float)($r['amount'] ?? 0);
                }
            }

            $byCity = [];
            foreach (['Playa del Carmen', 'Tulum'] as $resultCity) {
                $cityRows = $hkSvc->getCleaningsByMonth($yearOut, $monthOut, $resultCity, financialResults: true);
                $cityCleanings = $cleaningResults->getTotalsByType($yearOut, $monthOut, $resultCity);
                $byCity[] = ['city' => $resultCity] + CleaningResultsService::getFinancialTotals($cityRows, $cityCleanings, sprintf('%04d-%02d', $yearOut, $monthOut));
            }

            $financialView = [];
            if ($details !== null) {
                $lines = $details['cleanings'] ?? [];
                foreach ($details['extraJobs'] ?? [] as $row) {
                    $lines[] = $row + ['category'=>'Limpiezas Extra', 'source'=>'transaction'];
                }
                foreach ($rows as $row) {
                    $category = CleaningResultsService::financialTransactionCategory($row, $yearMonth);
                    if ($category === null) continue;
                    $label = $category === 13 ? 'Blancos Extra' : ($row['category_name'] ?: 'Uncategorized');
                    $lines[] = $row + ['category'=>$label, 'source'=>'transaction'];
                }
                foreach ($hrRows as $row) {
                    $lines[] = ['id'=>$row['id'], 'source'=>'payroll', 'category'=>'HR', 'date'=>$row['period_start'],
                        'cost_centre'=>$row['cost_centre'], 'description'=>trim($row['employee_shortname'].' · '.$row['type']),
                        'paid'=>$row['amount'], 'charged'=>0];
                }
                $financialView = ['financialLines'=>$lines, 'cleaningWarnings'=>$this->isGranted('ROLE_MANAGER') ? array_values($details['warnings'] ?? []) : [],
                    'jobWarnings'=>$this->isGranted('ROLE_ADMIN') ? $hkSvc->getFinancialJobWarnings($yearMonth, 'hk') : []];
            }

            return $financialView + [
                'financialTotals' => $companyTotals,
                'by_city' => $byCity,
                'data' => $rows,
                'hr' => [
                    'rows' => $hrRows,
                    'summary' => [
                        'count' => count($hrRows),
                        'amount' => round($hrAmount, 2),
                        'salary' => round($hrSalary, 2),
                        'advances' => round($hrAdvances, 2),
                    ],
                ],
                'summary' => [
                    'count' => count($rows),
                    'charged' => $financialTotals['charged'],
                    'paid' => $financialTotals['paid'],
                    'balance' => $financialTotals['balance'],
                    'hr_amount' => round($hrAmount, 2),
                    'hr_salary' => round($hrSalary, 2),
                    'hr_advances' => round($hrAdvances, 2),
                    'cleanings' => $cleaningTypeTotals,
                    'playa_cleanings' => [
                        'charged' => round($playaCharged, 2),
                        'laundry' => round($playaLaundry, 2),
                        'fixed_hr_cost' => round($playaFixedHr, 2),
                        'external_hr_cost' => round($playaExternalHrCost, 2),
                        'result' => $playaBalances['result'],
                        'categories' => $playaBalances['categories'],
                        'counts' => $playaBalances['counts'],
                        'warnings' => $playaBalances['warnings'],
                    ],
                    'tulum_cleanings' => $tulumBalances,
                ],
            ];
        };

        // Scope routing
        if ($scope === 'hk') {
            $hkBlock = $buildHkBlock();

            return $this->json([
                'ok' => true,
                'scope' => 'hk',
                'year' => $yearOut,
                'month' => $monthOut,
                'yearMonth' => $yearMonth,
                'data' => $hkBlock,
            ]);
        }

        if ($scope === 'owners2') {
            $o2 = $o2Svc->getMonthlySummary($yearOut, $monthOut, [
                'includeBookings' => $includeBookingsBool,
                'includeTransactionEditors' => true,
            ]);

            $o2['canReviewCancellationCommission'] = $this->isGranted('ROLE_MANAGER');
            $o2['jobWarnings'] = $this->isGranted('ROLE_ADMIN') ? $hkSvc->getFinancialJobWarnings($yearMonth, 'hausin') : [];

            return $this->json([
                'ok' => true,
                'scope' => 'owners2',
                'year' => $yearOut,
                'month' => $monthOut,
                'yearMonth' => $yearMonth,
                'data' => $o2,
            ]);
        }

        // scope=all
        $o2 = $o2Svc->getMonthlySummary($yearOut, $monthOut, [
            'includeBookings' => $includeBookingsBool,
        ]);

        $hkBlock = $buildHkBlock();

        $hausin = $o2['financialTotals'];
        $o2Net = $hausin['income'] - $hausin['expenses'];
        $hkNet = $hkBlock['financialTotals']['income'] - $hkBlock['financialTotals']['expenses'];

        if ($scope === 'overview') {
            return $this->json([
                'month' => $yearMonth,
                'hausin' => $hausin,
                'housekeepers' => $hkBlock['financialTotals'],
                'commercial' => $dashboard->commercialOverview($yearMonth) + ['commissions' => $o2['commissionTotals']],
            ]);
        }

        $allSummary = [
            'owners2_net' => $o2Net,
            'hk_balance' => round($hkNet, 2),
            'net' => round($o2Net + $hkNet, 2),
        ];

        return $this->json([
            'ok' => true,
            'scope' => 'all',
            'year' => $yearOut,
            'month' => $monthOut,
            'yearMonth' => $yearMonth,
            'data' => [
                'owners2' => $o2,
                'housekeepers' => $hkBlock,
                'summary' => $allSummary,
            ],
        ]);
    }
}

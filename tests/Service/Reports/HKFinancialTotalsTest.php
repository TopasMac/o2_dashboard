<?php
namespace App\Tests\Service\Reports;

use App\Service\Reports\CleaningResultsService;
use PHPUnit\Framework\TestCase;

final class HKFinancialTotalsTest extends TestCase
{
    public function testNovemberHeadlineMatchesDisplayedCategoriesAndDoesNotCountCleaningTransactionsTwice(): void
    {
        $rows = [
            ['category_id' => 7, 'charged' => 9999, 'paid' => 999],
            ['category_id' => 8, 'charged' => 9999, 'paid' => 999],
            ['category_id' => 14, 'charged' => 9999, 'paid' => 999],
            ['category_id' => 13, 'charged' => 150, 'paid' => 150],
            ['category_id' => 1, 'charged' => 200, 'paid' => 200],
            ['category_id' => 3, 'charged' => 1825, 'paid' => 2050],
            ['category_id' => 2, 'charged' => 16210, 'paid' => 14700],
            ['category_id' => 4, 'charged' => 340, 'paid' => 340],
            ['category_id' => 5, 'charged' => 150, 'paid' => 150],
        ];
        self::assertSame(['charged' => 51875.0, 'paid' => 44142.0, 'balance' => 7733.0], CleaningResultsService::getFinancialTotals($rows, ['checkout' => 32200, 'checkout_paid' => 25952, 'owner' => 800, 'owner_paid' => 600], '2026-11'));
    }

    public function testDecemberCleaningJobEquipmentDoesNotDuplicateCanonicalCostsAndPendingJobsAreExcluded(): void
    {
        self::assertSame(['charged' => 130.0, 'paid' => 60.0, 'balance' => 70.0], CleaningResultsService::getFinancialTotals([
            ['category_id' => 3, 'service_job_category_id' => 8, 'service_job_status' => 'done', 'charged' => 999, 'paid' => 999],
            ['category_id' => 3, 'service_job_category_id' => 13, 'service_job_status' => 'done', 'charged' => 30, 'paid' => 10],
            ['category_id' => 3, 'service_job_category_id' => 13, 'service_job_status' => 'pending', 'charged' => 999, 'paid' => 999],
        ], ['extra' => 100, 'extra_paid' => 50], '2026-12'));
    }
}

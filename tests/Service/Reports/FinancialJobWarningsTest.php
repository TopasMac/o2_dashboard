<?php
namespace App\Tests\Service\Reports;

use App\Service\Reports\HKMonthlySummaryService;
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\TestCase;

final class FinancialJobWarningsTest extends TestCase
{
    public function testDestinationDueDateAndEitherAllocationSource(): void
    {
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        foreach ([
            'unit (id INTEGER, unit_name TEXT, city TEXT, status TEXT)',
            'service_providers (id INTEGER, name TEXT)',
            'service_job (id INTEGER, category_id INTEGER, scheduled_date TEXT, unit_id INTEGER, description TEXT, provider_id INTEGER, status TEXT)',
            'hktransactions (service_job_id INTEGER, unit_id INTEGER)',
            'shuttle_allocation (job_id INTEGER)',
        ] as $table) $db->executeStatement('CREATE TABLE '.$table);
        $db->executeStatement("INSERT INTO unit (id,unit_name,city) VALUES (1,'Example','Tulum')");
        foreach ([[1,23,10,'done'],[2,8,11,'pending'],[3,8,12,'pending'],[4,23,10,'done'],[5,8,10,'done'],[6,8,10,'cancelled']] as [$id,$category,$day,$status]) {
            $db->insert('service_job', ['id'=>$id,'category_id'=>$category,'unit_id'=>1,'scheduled_date'=>"2026-12-$day",'status'=>$status]);
        }
        $db->insert('shuttle_allocation',['job_id'=>4]);
        $db->insert('hktransactions',['service_job_id'=>5,'unit_id'=>1]);
        $service = new HKMonthlySummaryService($db);
        foreach (['hausin'=>[1],'hk'=>[2]] as $scope=>$expected) {
            $rows=$service->getFinancialJobWarnings('2026-12',$scope,new \DateTimeImmutable('2026-12-11',new \DateTimeZone('America/Cancun')));
            self::assertEquals($expected,array_column($rows,'id'));
        }
    }
}

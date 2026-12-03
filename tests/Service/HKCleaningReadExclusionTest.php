<?php
namespace App\Tests\Service;

use App\Service\HKCleaningReadService;
use Doctrine\DBAL\{ArrayParameterType, Connection, Result};
use PHPUnit\Framework\TestCase;

final class HKCleaningReadExclusionTest extends TestCase
{
    public function testDirectUnitFilterCannotBypassEmployeeExclusionsOrInflateTotal(): void
    {
        $connection = $this->createMock(Connection::class);
        $result = $this->createMock(Result::class);
        $result->method('fetchOne')->willReturn(0);
        $result->method('fetchAllAssociative')->willReturn([]);
        $connection->expects(self::exactly(2))->method('executeQuery')->willReturnCallback(function ($sql, $params, $types) use ($result) {
            self::assertStringContainsString('hc.unit_id NOT IN (:excludedUnits)', $sql);
            self::assertStringContainsString('hc.unit_id = :unitId', $sql);
            self::assertSame([51], $params['excludedUnits']);
            self::assertSame(51, $params['unitId']);
            self::assertSame(ArrayParameterType::INTEGER, $types['excludedUnits']);
            return $result;
        });
        $data = (new HKCleaningReadService($connection))->list(['unitId'=>51,'excludedUnitIds'=>[51],'page'=>1,'pageSize'=>25]);
        self::assertSame([], $data['rows']); self::assertSame(0, $data['total']);
    }
}

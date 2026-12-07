<?php

namespace App\Tests\Service;

use App\Service\MobileUnitAccessService;
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\TestCase;

final class MobileUnitLookupTest extends TestCase
{
    public function testSelectorProjectionAndScopedSingleUnitLookup(): void
    {
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $db->executeStatement('CREATE TABLE unit (id INTEGER, unit_name TEXT, city TEXT, status TEXT, date_ended TEXT, unit_number TEXT, unit_floor TEXT, access_type TEXT, access_code TEXT, wifi_name TEXT, wifi_password TEXT, condo_id INTEGER)');
        $db->executeStatement('CREATE TABLE condo (id INTEGER, condo_name TEXT, door_code TEXT, google_maps TEXT)');
        foreach (['Tulum', 'Playa del Carmen'] as $i => $city) {
            $db->insert('unit', ['id' => $i + 1, 'unit_name' => "Test $i", 'city' => $city, 'status' => 'Onboarding', 'access_code' => '00A#']);
        }
        $service = new MobileUnitAccessService($db);
        $options = $service->list(null, optionsOnly: true);
        self::assertCount(2, $options);
        self::assertSame(['id', 'unit_name', 'city'], array_keys($options[0]));
        self::assertSame([], $service->list('Tulum', unitId: 2));
        self::assertSame('00A#', $service->list('Tulum', unitId: 1)[0]['access_code']);
        $db->update('unit', ['status' => 'Inactive'], ['id' => 1]);
        self::assertSame([], $service->list(null, unitId: 1));
    }
}

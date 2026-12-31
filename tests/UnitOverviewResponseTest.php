<?php

namespace App\Tests;

use App\Controller\Api\UnitsController;
use App\Service\UnitDetailsService;
use App\Entity\Condo;
use Doctrine\ORM\EntityManagerInterface;
use PHPUnit\Framework\TestCase;

final class UnitOverviewResponseTest extends TestCase
{
    public function testAdminWorkspaceUsesTheDashboardGateInProduction(): void
    {
        foreach (['getAdminOverview','unitCard'] as $name) {
            $method = new \ReflectionMethod(UnitsController::class, $name);
            $route = $method->getAttributes(\Symfony\Component\Routing\Attribute\Route::class, \ReflectionAttribute::IS_INSTANCEOF)[0]->newInstance();
            self::assertNull($route->getEnv());
            self::assertSame("service('property_dashboard').enabled()", $route->getCondition());
            $access = $method->getAttributes(\Symfony\Component\Security\Http\Attribute\IsGranted::class);
            self::assertSame('ROLE_ADMIN', $access[0]->newInstance()->attribute);
        }
    }

    public function testDrawerReturnsJoinedAccessFieldsOnlyForAdmin(): void
    {
        $method = new \ReflectionMethod(UnitsController::class, 'getUnitDetails');
        $access = $method->getAttributes(\Symfony\Component\Security\Http\Attribute\IsGranted::class);
        self::assertSame('ROLE_ADMIN', $access[0]->newInstance()->attribute);
        $details = $this->createMock(UnitDetailsService::class);
        $details->method('getDetails')->willReturn([
            'id'=>42, 'city'=>'Tulum', 'door_code'=>'0004#', 'condo_google_maps'=>'https://example.org/map',
            'wifi_password'=>'test', 'backup_lockbox'=>'private', 'airbnb_pass'=>'private',
        ]);
        $controller = new UnitsController();
        $response = $controller->getUnitDetails(42, $details);
        self::assertTrue($response->headers->hasCacheControlDirective('no-store'));
        self::assertEquals(['id'=>42, 'city'=>'Tulum', 'door_code'=>'0004#',
            'condo_google_maps'=>'https://example.org/map', 'wifi_password'=>'test'], json_decode($response->getContent(), true));
        self::assertEquals(['id'=>42, 'city'=>'Tulum'], json_decode($controller->getUnitOverview(42, $details)->getContent(), true));
    }

    public function testAdminDrawerAndCalendarAreSeparate(): void
    {
        $details = $this->createMock(UnitDetailsService::class);
        $details->method('getDetails')->willReturn([
            'unit_name'=>'Suite', 'access_code'=>'001', 'airbnb_pass'=>'secret', 'airbnb_ical'=>'private',
            'private_ical_enabled'=>true, 'ical_export_token'=>'token', 'future_field'=>'private',
        ]);
        $controller = new UnitsController();
        $drawer = $controller->getUnitDetails(42, $details);
        self::assertTrue($drawer->headers->hasCacheControlDirective('no-store'));
        self::assertSame(['unit_name'=>'Suite', 'access_code'=>'001'], json_decode($drawer->getContent(), true));
        $edit = $controller->editData(42, $details);
        self::assertTrue($edit->headers->hasCacheControlDirective('no-store'));
        self::assertSame(['unit_name'=>'Suite', 'access_code'=>'001', 'airbnb_ical'=>'private',
            'private_ical_enabled'=>true], json_decode($edit->getContent(), true));
        $link = $controller->calendarLink(42, $details);
        self::assertTrue($link->headers->hasCacheControlDirective('no-store'));
        self::assertSame(['path'=>'/ical/export/unit/42.ics?token=token'], json_decode($link->getContent(), true));
    }

    public function testDisabledCalendarDoesNotReleaseAnExistingToken(): void
    {
        $details = $this->createMock(UnitDetailsService::class);
        $details->method('getDetails')->willReturn(['private_ical_enabled'=>false, 'ical_export_token'=>'unused-token']);
        $response = (new UnitsController())->calendarLink(42, $details);
        self::assertSame(404, $response->getStatusCode());
        self::assertTrue($response->headers->hasCacheControlDirective('no-store'));
        self::assertStringNotContainsString('unused-token', $response->getContent());
    }

    public function testOperationalRowsExcludeOwnerAndPrivateFields(): void
    {
        $visible = ['id'=>42, 'unit_name'=>'Suite', 'cleaning_fee'=>0];
        self::assertSame([$visible], \App\Service\UnitListService::operationalRows([$visible + [
            'client_id'=>1, 'client_name'=>'Owner', 'cc_email'=>'private', 'future_field'=>'private',
            'wifi_password'=>'private', 'payment_type'=>'private', 'private_ical_enabled'=>true,
        ]]));
    }

    public function testOnlyDisplayFieldsAreReturned(): void
    {
        $expected = [
            'id' => 42, 'unit_name' => 'Test', 'status' => 'Active', 'client_name' => 'Owner',
            'date_started' => null, 'type' => 'Studio', 'city' => 'Tulum', 'condo_name' => '',
            'beds' => 1, 'baths' => 0, 'pax' => 2,
        ];
        $service = $this->createMock(UnitDetailsService::class);
        $service->expects(self::once())->method('getDetails')->with(42)->willReturn($expected + [
            'wifi_password' => 'private', 'access_code' => 'private', 'airbnb_pass' => 'private',
            'ical_export_token' => 'private', 'future_field' => 'private',
        ]);
        $response = (new UnitsController())->getUnitOverview(42, $service);
        self::assertSame($expected, json_decode($response->getContent(), true));
    }

    public function testHoaBankingIsOnlyIncludedForAdminWhenHausInPays(): void
    {
        $service = $this->createMock(UnitDetailsService::class);
        $row = ['condo_id'=>7, 'hoa_amount'=>1250];
        $service->method('getDetails')->willReturn($row + ['hoa'=>true], $row + ['hoa'=>false], $row + ['hoa'=>true]);
        $em = $this->createMock(EntityManagerInterface::class);
        $em->expects(self::once())->method('find')->with(Condo::class, 7)->willReturn(
            (new Condo())->setHoaBank('Bank')->setHoaAccountName('Holder')->setHoaAccountNr('00123')
        );
        $controller = new UnitsController();
        $paid = json_decode($controller->getAdminOverview(42, $service, $em)->getContent(), true);
        $unpaid = json_decode($controller->getAdminOverview(42, $service, $em)->getContent(), true);
        $overview = json_decode($controller->getUnitOverview(42, $service)->getContent(), true);
        foreach (['hoa_amount'=>1250, 'hoa_bank'=>'Bank', 'hoa_account_name'=>'Holder', 'hoa_account_nr'=>'00123'] as $key=>$value) {
            self::assertSame($value, $paid[$key]);
            self::assertArrayNotHasKey($key, $unpaid);
            self::assertArrayNotHasKey($key, $overview);
        }
    }

    public function testInternetAndWaterFieldsRequireAdminSummaryAndPaymentResponsibility(): void
    {
        $fields = ['internet_isp'=>'Telmex', 'internet_reference'=>'00123', 'internet_cost'=>499,
            'internet_deadline'=>15, 'internet_pago'=>'00456', 'water_reference'=>'00127', 'water_deadline'=>12];
        $service = $this->createMock(UnitDetailsService::class);
        $service->method('getDetails')->willReturn($fields + ['internet'=>true, 'water'=>true], $fields + ['internet'=>false, 'water'=>false], $fields);
        $em = $this->createMock(EntityManagerInterface::class);
        $controller = new UnitsController();
        $paid = json_decode($controller->getAdminOverview(42, $service, $em)->getContent(), true);
        $unpaid = json_decode($controller->getAdminOverview(42, $service, $em)->getContent(), true);
        self::assertSame($fields, array_intersect_key($paid, $fields));
        self::assertSame([], array_intersect_key($unpaid, $fields));
        self::assertSame([], json_decode($controller->getUnitOverview(42, $service)->getContent(), true));
    }

    public function testAdminSummaryAndAccessAreSeparate(): void
    {
        $service = $this->createMock(UnitDetailsService::class);
        $service->method('getDetails')->willReturn([
            'private_ical_enabled'=>true, 'airbnb_ical'=>'https://airbnb.com/calendar/ical/42.ics?s=private',
            'notes'=>'Test', 'cleaning_fee'=>0, 'cfe'=>true, 'water'=>false, 'wifi_password'=>'private', 'door_code'=>'0012', 'airbnb_pass'=>'private',
        ]);
        $controller = new UnitsController();
        $summary = $controller->getAdminOverview(42, $service, $this->createMock(EntityManagerInterface::class));
        self::assertTrue($summary->headers->hasCacheControlDirective('no-store'));
        self::assertSame(['notes'=>'Test', 'cleaning_fee'=>0, 'cfe'=>true, 'water'=>false,
            'calendar_sync'=>['enabled'=>true, 'configured'=>true, 'last_success'=>null], 'available'=>[
            'access_code'=>false, 'backup_lockbox'=>false, 'door_code'=>true, 'wifi_password'=>true,
        ]], json_decode($summary->getContent(), true));
        $access = $controller->getUnitAccess(42, 'door_code', $service);
        self::assertTrue($access->headers->hasCacheControlDirective('no-store'));
        self::assertSame(['value'=>'0012'], json_decode($access->getContent(), true));
        $this->expectException(\Symfony\Component\HttpKernel\Exception\NotFoundHttpException::class);
        $controller->getUnitAccess(42, 'airbnb_pass', $service);
    }
}

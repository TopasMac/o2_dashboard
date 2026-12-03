<?php
namespace App\Tests\Controller;

use App\Controller\Api\HKCleaningsReconcileController;
use App\Service\HKReconcileService;
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\Container;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Security\Http\Attribute\IsGranted;

final class CleaningReviewTest extends TestCase
{
    public function testReviewIncludesPendingWithoutChangingTheExistingList(): void
    {
        $service = $this->createMock(HKReconcileService::class);
        $service->expects(self::once())->method('getMonthView')->with('2026-12', 'Tulum', true)->willReturn(['rows' => [['id' => 1, 'status' => 'pending']]]);
        $controller = new HKCleaningsReconcileController();
        $controller->setContainer(new Container());
        $response = $controller->review(new Request(['month' => '2026-12', 'city' => 'Tulum']), $service);
        self::assertSame(200, $response->getStatusCode());
        self::assertSame('pending', json_decode($response->getContent(), true)['data'][0]['status']);
        $guard = (new \ReflectionMethod($controller, 'review'))->getAttributes(IsGranted::class);
        self::assertSame('ROLE_MANAGER', $guard[0]->newInstance()->attribute);
        foreach (['2026-13', 'bad'] as $month) {
            self::assertSame(400, $controller->review(new Request(['month' => $month, 'city' => 'Tulum']), $service)->getStatusCode());
        }
    }
    public function testReconciliationListIncludesPendingTulumCleaningsWithoutReportingThem(): void
    {
        $service = $this->createMock(HKReconcileService::class);
        $service->expects(self::once())->method('getMonthView')->with('2026-11', ['Tulum'], true)->willReturn([
            'rows' => [['id' => 1, 'status' => 'pending', 'report_status' => 'pending']],
            'totals' => ['charged' => '0.00', 'diff' => '0.00'],
        ]);
        $controller = new HKCleaningsReconcileController();
        $controller->setContainer(new Container());
        $response = $controller->list(new Request(['month' => '2026-11', 'city' => 'Tulum']), $service);
        self::assertSame(200, $response->getStatusCode());
        $body = json_decode($response->getContent(), true);
        self::assertSame('pending', $body['data'][0]['status']);
        self::assertSame('pending', $body['data'][0]['report_status']);
        self::assertSame('0.00', $body['totals']['charged']);
    }
}

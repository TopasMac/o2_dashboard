<?php

namespace App\Tests\Controller;

use App\Controller\Api\PortfolioPerformanceController;
use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

final class PortfolioPerformanceTest extends TestCase
{
    public function testAdminReadOnlyRouteInAllEnvironments(): void
    {
        $method = new \ReflectionMethod(PortfolioPerformanceController::class, '__invoke');
        $route = $method->getAttributes(Route::class)[0]->newInstance();
        self::assertNull($route->getEnv());
        self::assertSame('/api/portfolio-performance', $route->getPath());
        self::assertSame(['GET'], $route->getMethods());
        self::assertSame('ROLE_ADMIN', $method->getAttributes(IsGranted::class)[0]->getArguments()[0]);
        $db = $this->createMock(Connection::class);
        $db->expects(self::exactly(3))->method('fetchAllAssociative')->with(self::stringStartsWith('SELECT'))->willReturn([]);
        $response = (new PortfolioPerformanceController())($db);
        self::assertTrue($response->headers->hasCacheControlDirective('no-store'));
        self::assertSame([], json_decode($response->getContent(), true)['units']);
    }
}

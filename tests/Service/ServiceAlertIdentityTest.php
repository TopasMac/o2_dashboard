<?php

namespace App\Tests\Service;

use App\Service\ServiceAlertIdentity;
use PHPUnit\Framework\TestCase;

final class ServiceAlertIdentityTest extends TestCase
{
    public function testEscalationSharesIdentityButPeriodUnitAndMismatchDoNot(): void
    {
        $alert = ['type' => 'service-payment-due-soon', 'unitId' => 42, 'service' => 'Internet', 'yearMonth' => '2026-11'];
        $key = ServiceAlertIdentity::forAlert($alert);
        self::assertSame('service-payment:missing:internet:42:2026-11', $key);
        self::assertSame($key, ServiceAlertIdentity::forAlert(array_replace($alert, ['type' => 'service-payment-overdue'])));
        self::assertNotSame($key, ServiceAlertIdentity::forAlert(array_replace($alert, ['unitId' => 43])));
        self::assertNotSame($key, ServiceAlertIdentity::forAlert(array_replace($alert, ['yearMonth' => '2026-12'])));
        $mismatch = array_replace($alert, ['type' => 'service-payment-mismatch', 'expected' => 100, 'paid' => 90]);
        self::assertNotSame($key, ServiceAlertIdentity::forAlert($mismatch));
        self::assertNotSame(ServiceAlertIdentity::forAlert($mismatch), ServiceAlertIdentity::forAlert(array_replace($mismatch, ['paid' => 95])));
        self::assertTrue(ServiceAlertIdentity::isValid($key));
        self::assertTrue(ServiceAlertIdentity::isValid(ServiceAlertIdentity::forAlert($mismatch)));
        self::assertFalse(ServiceAlertIdentity::isValid('service-payment:missing:internet:42:2026-13'));
        self::assertFalse(ServiceAlertIdentity::isValid('booking-unpaid-42'));
    }
}

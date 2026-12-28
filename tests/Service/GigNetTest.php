<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Service\{GigNet, NotificationClock, NotificationStore};
use App\Tests\Support\NotificationDatabase;
use PHPUnit\Framework\TestCase;

final class GigNetTest extends TestCase
{
    private const URL = 'https://u111759153.ct.sendgrid.net/ls/click?upn=test-abc';
    private const MAIL = [
        'subject'=>'Factura GigNet - 12345RF', 'from'=>'no_reply@gignetmexico.com',
        'received_at'=>'2026-12-01T12:00:00Z',
        'html'=>'<a href="https://example.org/">Ver Factura</a> CXC/2026/123456
            <p>Fecha límite de pago: 11 de Diciembre del 2026</p><p>Monto a pagar: <b>$ 599.00</b></p><a href="'.self::URL.'">Link de pago</a>',
    ];

    public function testPaymentAndReplay(): void
    {
        $db = NotificationDatabase::withRatings();
        $db->insert('unit', ['id'=>1, 'unit_name'=>'Test']);
        $store = new NotificationStore($db, new NotificationClock());
        $unknown = GigNet::parse(self::MAIL, []);
        $known = GigNet::parse(self::MAIL, ['12345RF'=>1]);
        self::assertSame('2026-12-11', $known['due_date']);
        self::assertSame('Due: 11/12', $known['due_label']);
        self::assertSame(59900, $known['amount_cents']);
        self::assertSame(self::URL, $known['action_url']);
        self::assertSame(201, $store->import($unknown, 1)[0]);
        self::assertSame('resolved', $store->import($known, 1)[1]['status']);
        self::assertSame('duplicate', $store->import($known, 1)[1]['status']);
        $row = $store->inbox(1,'active',1,10)['items'][0];
        self::assertSame('GigNet · Test', $row['title']);
        self::assertSame('Link de pago', $row['action_label']);
        self::assertSame('high', $row['priority']);
        $next = GigNet::parse(str_replace('123456','123457',self::MAIL), ['12345RF'=>1]);
        self::assertSame(201, $store->import($next,1)[0]);
    }

    public function testRejectsUnexpectedMessages(): void
    {
        foreach (['11 de Diciembre'=>'31 de febrero','no_reply@'=>'other@','Factura GigNet'=>'Pago','CXC/'=>'Other/', '599.00'=>'599.009',
            'Link de pago'=>'Ver Factura','https://'=>'http://','sendgrid.net'=>'sendgrid.net.example.org',
            'test-abc'=>'test&other=1','Monto a pagar'=>'Monto a pagar: $ 100.00 Monto a pagar'] as $key=>$value) {
            try {
                GigNet::parse(str_replace($key,$value,self::MAIL), []);
                self::fail('Unexpectedly accepted '.$key);
            } catch (\InvalidArgumentException) {
                self::addToAssertionCount(1);
            }
        }
    }
}

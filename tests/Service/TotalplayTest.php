<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Service\{NotificationClock, NotificationStore, Totalplay};
use App\Tests\Support\NotificationDatabase;
use PHPUnit\Framework\TestCase;

final class TotalplayTest extends TestCase
{
    public function testUnknownContractIsResolvedInPlace(): void
    {
        $unknown = Totalplay::parse(self::MAIL, []);
        $known = Totalplay::parse(self::MAIL, self::ACCOUNTS);
        $db = NotificationDatabase::withRatings();
        $db->insert('unit', ['id' => $known['unit_id'], 'unit_name' => 'East']);
        $store = new NotificationStore($db, new NotificationClock());
        $id = $store->import($unknown, 1)[1]['id'];
        $row = $store->inbox(1, 'active', 1, 10)['items'][0];
        self::assertSame('Totalplay · (Unknown)', $row['title']);
        self::assertSame('high', $row['priority']);
        self::assertSame('0000000001', $row['payload']['contract']);
        self::assertSame($known['action_url'], $row['action_url']);
        self::assertSame('duplicate', $store->import($unknown, 1)[1]['status']);
        $store->mark(1, [$id], 'archive');
        self::assertSame('resolved', $store->import($known, 1)[1]['status']);
        self::assertSame('duplicate', $store->import($known, 1)[1]['status']);
        self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM notification'));
        self::assertSame('Totalplay · East', $db->fetchOne('SELECT title FROM notification WHERE id = ?', [$id]));
        self::assertSame(0, $store->inbox(1, 'active', 1, 10)['total']);
    }

    private const ACCOUNTS = ['0000000001' => 1];
    private const MAIL = [
        'from' => 'avisos@campaign.totalplay.com.mx', 'subject' => 'Estado De Cuenta Totalplay',
        'received_at' => '2026-12-05T06:24:00-06:00',
        'html' => '<p>No. de cuenta: <b>0000000001</b></p><p>Fecha de corte al 10 de diciembre de 2026</p>
            <p>Precio Pronto pago: <b>$669</b></p><p>Ahorra pagando antes del<br><strong>05 de enero de 2027</strong></p><p>Precio de lista: $719 Antes del 14 de diciembre de 2026</p>
            <a href="https://click.campaign.totalplay.com.mx/?qs=test-123">Ver estado de cuenta</a>
            <a href="https://example.org">Other</a>',
    ];

    public function testStatementAndMailboxReplay(): void
    {
        $db = NotificationDatabase::withRatings();
        $db->insert('unit', ['id' => 1, 'unit_name' => 'Test unit']);
        $store = new NotificationStore($db, new NotificationClock());
        $event = Totalplay::parse(self::MAIL, self::ACCOUNTS);
        self::assertSame('2027-01-05', $event['due_date']);
        self::assertSame('Due: 05/01', $event['due_label']);
        self::assertSame(66900, $event['amount_cents']);
        self::assertSame('2026-12-10', $event['cutoff']);
        self::assertSame('2026-12-05T12:24:00+00:00', $event['received_at']);
        self::assertSame(201, $store->import($event, 1)[0]);
        $event['received_at'] = '2026-12-05T12:25:00+00:00';
        self::assertSame('duplicate', $store->import($event, 1)[1]['status']);
        $inbox = $store->inbox(1, 'active', 1, 10);
        self::assertSame(1, $inbox['high_count']);
        $row = $inbox['items'][0];
        self::assertSame('Totalplay · Test unit', $row['title']);
        self::assertSame('Ver estado de cuenta', $row['action_label']);
        self::assertSame('https://click.campaign.totalplay.com.mx/?qs=test-123', $row['action_url']);
        $next = Totalplay::parse(str_replace(['diciembre', '$669'], ['noviembre', '$1,099.50'], self::MAIL), self::ACCOUNTS);
        self::assertSame(109950, $next['amount_cents']);
        self::assertSame(201, $store->import($next, 1)[0]);
    }

    public function testInvalidStatements(): void
    {
        foreach (['avisos@' => 'unknown@', '0000000001' => 'invalid', '10 de diciembre' => '31 de febrero',
            '05 de enero' => '31 de febrero', 'Ahorra pagando' => 'Paga',
            'Ahorra pagando antes del' => 'Ahorra pagando antes del 1 de enero de 2027 Ahorra pagando antes del',
            'Precio Pronto' => 'Precio normal', 'https://' => 'http://', '.mx/' => '.mx.invalid/',
            'Ver estado' => 'Pagar', '$669' => '$669.999', 'test-123' => 'test&url=other'] as $key => $value) {
            try {
                Totalplay::parse(str_replace($key, $value, self::MAIL), self::ACCOUNTS);
                self::fail('Accepted invalid '.$key);
            } catch (\InvalidArgumentException $e) {
                self::assertStringNotContainsString('test-123', $e->getMessage());
            }
        }
    }
}

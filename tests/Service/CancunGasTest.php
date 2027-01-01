<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Service\{CancunGas, NotificationClock, NotificationStore};
use App\Tests\Support\NotificationDatabase;
use PHPUnit\Framework\TestCase;

final class CancunGasTest extends TestCase
{
    public function testUnknownContractIsResolvedInPlace(): void
    {
        $mail = $this->message('10000000001');
        $unknown = CancunGas::parse($mail, 'forward@example.test', []);
        $known = $this->parse($mail);
        $db = NotificationDatabase::withRatings();
        $db->insert('unit', ['id' => $known['unit_id'], 'unit_name' => 'East']);
        $store = new NotificationStore($db, new NotificationClock());
        $id = $store->import($unknown, 1)[1]['id'];
        $row = $store->inbox(1, 'active', 1, 10)['items'][0];
        self::assertSame('(Unknown) · Cancun Gas', $row['title']);
        self::assertSame('high', $row['priority']);
        self::assertSame('10000000001', $row['payload']['contract']);
        self::assertSame($known['action_url'], $row['action_url']);
        self::assertSame('duplicate', $store->import($unknown, 1)[1]['status']);
        $store->mark(1, [$id], 'archive');
        self::assertSame('resolved', $store->import($known, 1)[1]['status']);
        self::assertSame('duplicate', $store->import($known, 1)[1]['status']);
        self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM notification'));
        self::assertSame('East · Cancun Gas', $db->fetchOne('SELECT title FROM notification WHERE id = ?', [$id]));
        self::assertSame(0, $store->inbox(1, 'active', 1, 10)['total']);
    }

    private const CONTRACTS = ['10000000001' => 10, '10000000002' => 11];

    private function message(string $contract, string $id = '123456'): array
    {
        return [
            'from' => 'forward@example.test', 'subject' => 'Fwd: Su Ultimo Recibo',
            'received_at' => '2026-11-28T21:12:53-05:00',
            'html' => <<<HTML
                <p>CANCUN GAS &lt;no-reply@correo.cancungas.com&gt;</p>
                <p>Contrato Nro:&nbsp;<b>$contract</b></p>
                <a href="http://www.cancungas.com/gas_ferozo/zona_clientes/welcome_correo.php?id_recibo=$id">CLICK AQUI PARA PAGAR SU RECIBO</a>
                <a href="https://www.cancungas.com/gas_ferozo/recibo_buscar_vista_impresion.php?id=$id">CLICK AQUI PARA <span>VER</span> SU RECIBO</a>
                HTML,
        ];
    }

    private function parse(array $message): array
    {
        return CancunGas::parse($message, 'forward@example.test', self::CONTRACTS);
    }

    public function testBothContractsAndReplay(): void
    {
        $db = NotificationDatabase::withRatings();
        $db->insert('unit', ['id' => 10, 'unit_name' => 'East']);
        $db->insert('unit', ['id' => 11, 'unit_name' => 'West']);
        $store = new NotificationStore($db, new NotificationClock());
        foreach (array_keys(self::CONTRACTS) as $contract) {
            $event = $this->parse($this->message((string) $contract));
            [$status, $body] = $store->import($event, 1);
            self::assertSame(201, $status);
            $store->mark(1, [$body['id']], 'read');
            $event['received_at'] = '2026-12-01T00:00:00Z';
            self::assertSame('duplicate', $store->import($event, 1)[1]['status']);
        }
        $inbox = $store->inbox(1, 'active', 1, 10);
        self::assertSame(2, $inbox['total']);
        self::assertSame(2, $inbox['high_count']);
        self::assertSame(['high', 'high'], array_column($inbox['items'], 'priority'));
        self::assertSame(0, $inbox['unread_count']);
        self::assertSame(0, $store->inbox(2, 'active', 1, 10)['total']);
        foreach ($inbox['items'] as $row) {
            $unitId = self::CONTRACTS[$row['payload']['contract']];
            self::assertSame($unitId, $row['payload']['unit_id']);
            self::assertSame(($unitId === 10 ? 'East' : 'West').' · Cancun Gas', $row['title']);
            self::assertSame('Contract '.$row['payload']['contract'], $row['message']);
            self::assertSame('https://www.cancungas.com/gas_ferozo/recibo_buscar_vista_impresion.php?id=123456', $row['action_url']);
            self::assertSame('http://www.cancungas.com/gas_ferozo/zona_clientes/welcome_correo.php?id_recibo=123456', $row['payload']['payment_url']);
        }
        self::assertSame(201, $store->import($this->parse($this->message('10000000001', '234567')), 1)[0]);
    }

    public function testRejectsUntrustedOrAmbiguousInput(): void
    {
        $message = $this->message('10000000001');
        foreach ([
            'forward@example.test' => 'other@example.test', 'Su Ultimo Recibo' => 'Other',
            'no-reply@correo.cancungas.com' => 'fake@example.test', '10000000001' => 'invalid',
            'www.cancungas.com' => 'www.cancungas.com.example.org', 'id_recibo=123456' => 'id_recibo=999999',
            'https://' => 'http://', 'id=123456' => 'id=123456&next=evil', 'PAGAR' => 'OTHER', 'Contrato' => 'Contrato Nro: 10000000002 Contrato',
        ] as $original => $replacement) {
            try {
                $this->parse(str_replace((string) $original, $replacement, $message));
                self::fail('Unexpectedly accepted '.$original);
            } catch (\InvalidArgumentException $e) {
                self::assertStringNotContainsString('123456', $e->getMessage());
            }
        }
    }
}

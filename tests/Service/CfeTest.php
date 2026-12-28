<?php

namespace App\Tests\Service;

use App\Service\{Cfe, NotificationStore, NotificationClock};
use App\Tests\Support\NotificationDatabase;
use PHPUnit\Framework\TestCase;

final class CfeTest extends TestCase
{
    private function mail(): array
    {
        $html = '<table><tr><td>SERVICIO(S):</td><td>PDF</td><td>XML</td></tr>';
        foreach (['000000000001','000000000002','000000000003'] as $id) {
            $pdf = 'https://app.cfe.mx/Aplicaciones/OTROS/ConfirmacionAccesoServicios/DescargaFacturas.aspx?rpu='.$id.'&serie=AA&folio=123&hash=test&ta=1&idC=1&idA=2';
            $url = 'https://acs-ussc-dev-mtcfe-01.action.azurecomm.net/api/v2/a/c?url='.rawurlencode($pdf);
            $html .= '<tr><td>'.$id.'</td><td><a href="'.$url.'">Ver</a></td><td><a href="https://example.org/xml">Ver</a></td></tr>';
        }
        return ['html'=>$html.'</table>', 'from'=>Cfe::SENDER, 'subject'=>'Aviso de Factura','received_at'=>'2026-12-09T12:00:00Z'];
    }

    public function testDuplicateReferenceRequiresOverride(): void
    {
        $units = [['id' => 1, 'cfe_reference' => '000 000 000 001'], ['id' => 2, 'cfe_reference' => '000000000001']];
        self::assertNull(Cfe::mapping($units, [])['000000000001']);
        self::assertSame(2, Cfe::mapping($units, ['000000000001' => 2])['000000000001']);
        self::assertFalse(Cfe::mapping($units, ['000000000001' => false])['000000000001']);
    }

    public function testRowsAndReplay(): void
    {
        $db = NotificationDatabase::withRatings();
        $db->insert('unit', ['id'=>1,'unit_name'=>'East']);
        $store = new NotificationStore($db, new NotificationClock());
        $map = ['000000000001'=>1,'000000000003'=>false];
        $events = Cfe::parse($this->mail(), $map);
        self::assertCount(2,$events);
        self::assertNull($events[1]['unit_id']);
        foreach ($events as $event) {
            self::assertStringStartsWith('https://app.cfe.mx/', $event['action_url']);
            self::assertStringContainsString('rpu='.$event['contract'], $event['action_url']);
            self::assertSame(201,$store->import($event,1)[0]);
            self::assertSame('duplicate',$store->import($event,1)[1]['status']);
        }
        self::assertSame(2,$store->inbox(1,'active',1,10)['high_count']);
        $events[1]['unit_id']=1;
        self::assertSame('resolved',$store->import($events[1],1)[1]['status']);
        self::assertSame(['East · CFE','East · CFE'],array_column($store->inbox(1,'active',1,10)['items'],'title'));
    }

    public function testInvalidLinksAndHeaders(): void
    {
        foreach (['app.cfe.mx'=>'app.cfe.mx.example.org','ta%3D1'=>'ta%3D2','rpu%3D0'=>'rpu%3D9','PDF'=>'XML','cfecontigo@'=>'other@'] as $before=>$after) {
            try {
                Cfe::parse(str_replace($before,$after,$this->mail()), []);
                self::fail('Accepted '.$before);
            } catch (\InvalidArgumentException) {
                self::addToAssertionCount(1);
            }
        }
    }
}

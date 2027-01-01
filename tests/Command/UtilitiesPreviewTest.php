<?php

declare(strict_types=1);

namespace App\Tests\Command;

use App\Command\CancunGasCommand;
use App\Communications\AdministrationGraph;
use App\Service\{Cfe, GigNet, NotificationClock, NotificationStore, Totalplay};
use App\Tests\Support\NotificationDatabase;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Output\BufferedOutput;
use Symfony\Component\Console\Tester\CommandTester;
use Symfony\Component\HttpClient\{MockHttpClient, Response\MockResponse};

final class UtilitiesPreviewTest extends TestCase
{
    private const SETTINGS = ['forwarder'=>'test@example.org', 'contracts'=>['123'=>1],
        'totalplay'=>['0000000001'=>1], 'gignet'=>['12345RF'=>1]];
    private const START = '2026-12-28T05:00:00Z';

    private function message(string $from, string $subject, string $html = '', bool $read = false): array
    {
        return ['from'=>['emailAddress'=>['address'=>$from]], 'subject'=>$subject,
            'receivedDateTime'=>self::START, 'isRead'=>$read, 'body'=>['contentType'=>'html','content'=>$html]];
    }

    public function testSecondaryPreviewIncludesUnreadWithoutWriting(): void
    {
        $db = NotificationDatabase::withRatings();
        $command = new CancunGasCommand($db,new NotificationStore($db,new NotificationClock()),'',1,false,'prod');
        $http = new MockHttpClient(function ($method,$url) {
            self::assertSame('GET',$method);
            if (!str_contains($url,'/messages')) return new MockResponse('{"value":[{"id":"f"}]}');
            if (str_contains($url,'/messages?')) {
                self::assertStringContainsString(Totalplay::SECOND_SENDER,urldecode($url));
            }
            $mail = ['id'=>'secondary'] + $this->message(Totalplay::SECOND_SENDER,'Estado de Cuenta TOTALPLAY');
            return new MockResponse(json_encode(str_contains($url,'/messages/secondary?') ? $mail :
                ['value'=>[$mail], '@odata.deltaLink'=>AdministrationGraph::FOLDERS.'/f/messages/delta?$deltatoken=test']));
        });
        $output = new BufferedOutput();
        $process = new \ReflectionMethod($command,'processMailbox');
        $path = tempnam(sys_get_temp_dir(),'checkpoint-');
        try {
            file_put_contents($path,'preserve');
            self::assertSame(0,$process->invoke($command,$http,'fixture',self::SETTINGS,false,false,$output,$path));
            self::assertSame('preserve',file_get_contents($path));
        } finally {
            unlink($path);
        }
        $report = json_decode($output->fetch(),true,flags:JSON_THROW_ON_ERROR);
        self::assertSame(1,$report['providers']['totalplay']['mark_only']);
        self::assertSame(0,$report['total']['new']);
    }
    private function mailbox(array $messages, array &$patches, bool $preview): MockHttpClient
    {
        return new MockHttpClient(function ($method,$url,$options) use ($messages,&$patches,$preview) {
            if ($preview) self::assertSame('GET',$method);
            if ($method === 'PATCH') {
                self::assertSame(['isRead'=>true],json_decode($options['body'],true));
                $patches[] = basename($url);
                return new MockResponse('{}');
            }
            self::assertSame('GET',$method); // Also rules out sendMail.
            if (str_contains($url,'/messages/delta?')) {
                self::assertStringContainsString('receivedDateTime ge '.self::START,urldecode($url));
                $headers = [];
                foreach ($messages as $id=>$message) {
                    $headers[] = ['id'=>$id] + array_diff_key($message,['body'=>true,'isRead'=>true]);
                }
                return new MockResponse(json_encode(['value'=>$headers,
                    '@odata.deltaLink'=>AdministrationGraph::FOLDERS.'/f/messages/delta?$deltatoken=private']));
            }
            if (str_contains($url,'/messages/')) {
                $id = basename(parse_url($url,PHP_URL_PATH));
                self::assertNotSame('old',$id);
                self::assertStringContainsString('isRead',$url);
                return new MockResponse(json_encode(['id'=>$id]+$messages[$id]));
            }
            return new MockResponse('{"value":[{"id":"f"}]}');
        });
    }

    public function testReadOnlyScanMatchesProductionApply(): void
    {
        $db = NotificationDatabase::withRatings();
        $db->executeStatement('ALTER TABLE unit ADD COLUMN cfe INTEGER');
        $db->executeStatement('ALTER TABLE unit ADD COLUMN cfe_reference TEXT');
        $db->insert('unit',['id'=>1,'unit_name'=>'Test','cfe'=>1,'cfe_reference'=>'000000000001']);
        $store = new NotificationStore($db,new NotificationClock());
        $command = new CancunGasCommand($db,$store,'',1,false,'prod');
        $process = new \ReflectionMethod($command,'processMailbox');
        $secondary = $this->message(Totalplay::SECOND_SENDER,'Estado de Cuenta TOTALPLAY');
        $statement = $this->message(Totalplay::SENDER,Totalplay::SUBJECT,
            '<p>No. de cuenta: 0000000001 Fecha de corte al 10 de diciembre de 2026 Precio Pronto pago: $669</p>
            <p>Ahorra pagando antes del 05 de enero de 2027</p>
            <a href="https://click.campaign.totalplay.com.mx/?qs=private">Ver estado de cuenta</a>');
        $gig = $this->message(GigNet::SENDER,'Factura GigNet - 12345RF',
            '<p>CXC/2026/123456 Fecha límite de pago: 11 de Enero del 2027</p><p>Monto a pagar: $599.00</p>
            <a href="https://u111759153.ct.sendgrid.net/ls/click?upn=private">Link de pago</a>',true);
        $gas = $this->message('test@example.org','Fwd: Su Ultimo Recibo',
            '<p>no-reply@correo.cancungas.com Contrato Nro: 123</p>
            <a href="https://www.cancungas.com/gas_ferozo/recibo_buscar_vista_impresion.php?id=345">CLICK AQUI PARA VER SU RECIBO</a>
            <a href="http://www.cancungas.com/gas_ferozo/zona_clientes/welcome_correo.php?id_recibo=345">CLICK AQUI PARA PAGAR SU RECIBO</a>');
        $html = '<table><tr><td>SERVICIO(S):</td><td>PDF</td></tr>';
        foreach (['000000000001','000000000002'] as $number) {
            $html .= '<tr><td>'.$number.'</td><td><a href="https://app.cfe.mx/Aplicaciones/OTROS/ConfirmacionAccesoServicios/DescargaFacturas.aspx?rpu='
                .$number.'&serie=AA&folio=123&hash=test&ta=1&idC=1&idA=2">PDF</a></td></tr>';
        }
        $mixed = $this->message(Cfe::SENDER,Cfe::SUBJECT,$html.'</table>');
        $messages = [
            'old'=>['receivedDateTime'=>'2026-12-28T04:59:59Z']+$secondary,
            'only'=>$secondary, 'seen'=>['isRead'=>true]+$secondary,
            'statement'=>$statement, 'gig'=>$gig, 'gas'=>$gas,
            'repeat'=>['receivedDateTime'=>'2027-01-01T00:00:00Z']+$gas,
            'mixed'=>$mixed, 'invalid'=>$this->message(Cfe::SENDER,Cfe::SUBJECT,'private-body'),
        ];
        // Existing unknown Totalplay will resolve. GigNet is already fully mapped.
        foreach ([$statement,$gig] as $mail) {
            $input = ['subject'=>$mail['subject'],'from'=>$mail['from']['emailAddress']['address'],
                'html'=>$mail['body']['content'],'received_at'=>self::START];
            $event = $mail === $gig ? GigNet::parse($input,self::SETTINGS['gignet']) : Totalplay::parse($input,[]);
            self::assertSame(201,$store->import($event,1)[0]);
        }
        $patches = [];
        $state = tempnam(sys_get_temp_dir(),'preview-');
        try {
            file_put_contents($state,'unchanged');
            $before = $db->fetchOne('SELECT total_changes()');
            $db->executeStatement('PRAGMA query_only = ON');
            $output = new BufferedOutput();
            $http = $this->mailbox($messages,$patches,true);
            self::assertSame(1,$process->invoke($command,$http,'secret-token',self::SETTINGS,false,false,$output,$state));
            self::assertSame($before,$db->fetchOne('SELECT total_changes()'));
            self::assertSame('unchanged',file_get_contents($state));
            self::assertSame([],$patches);
            $text = $output->fetch();
            foreach (['private','https://','secret-token','000000000002','@'] as $secret) self::assertStringNotContainsString($secret,$text);
            $report = json_decode($text,true,flags:JSON_THROW_ON_ERROR);
            self::assertSame(['emails'=>8,'rejected'=>1,'secondary'=>2,'new'=>3,'duplicate'=>2,'resolved'=>1,
                'unknown'=>1,'blocked'=>0,'mark_processed'=>3,'mark_only'=>1,'remain_unread'=>2,'already_read'=>2],$report['total']);
            self::assertSame(2,$report['providers']['cfe']['new']);
            self::assertSame(1,$report['providers']['cfe']['unknown']);
            self::assertSame(1,$report['providers']['totalplay']['resolved']);
            self::assertSame(1,$report['providers']['gignet']['duplicate']);
            self::assertSame(1,$report['providers']['cancun_gas']['duplicate']);

            $db->executeStatement('PRAGMA query_only = OFF');
            $http = $this->mailbox($messages,$patches,false);
            self::assertSame(1,$process->invoke($command,$http,'fixture',self::SETTINGS,true,true,$output,$state));
            $lines = explode("\n",trim($output->fetch()));
            $apply = json_decode(end($lines),true,flags:JSON_THROW_ON_ERROR);
            foreach (['emails'=>'matched','new'=>'created','unknown'=>'unmapped','duplicate'=>'duplicate',
                'resolved'=>'resolved','secondary'=>'ignored','rejected'=>'rejected'] as $preview=>$actual) {
                self::assertSame($report['total'][$preview],$apply[$actual]);
            }
            self::assertSame(['only','statement','gas','repeat'],$patches);
            self::assertSame(5,(int)$db->fetchOne('SELECT COUNT(*) FROM notification'));
        } finally {
            unlink($state);
        }
    }
    public function testBlockedImportPreventsQueuedAcknowledgements(): void
    {
        $db = NotificationDatabase::withRatings();
        $db->executeStatement('ALTER TABLE unit ADD COLUMN cfe INTEGER');
        $db->executeStatement('ALTER TABLE unit ADD COLUMN cfe_reference TEXT');
        $store = new NotificationStore($db,new NotificationClock());
        $messages = [
            'secondary'=>$this->message(Totalplay::SECOND_SENDER,'Estado de Cuenta TOTALPLAY'),
            'gas'=>$this->message('test@example.org','Fwd: Su Ultimo Recibo',
                '<p>no-reply@correo.cancungas.com Contrato Nro: 123</p>
                <a href="https://www.cancungas.com/gas_ferozo/recibo_buscar_vista_impresion.php?id=345">CLICK AQUI PARA VER SU RECIBO</a>
                <a href="http://www.cancungas.com/gas_ferozo/zona_clientes/welcome_correo.php?id_recibo=345">CLICK AQUI PARA PAGAR SU RECIBO</a>'),
        ];
        $patches = [];
        $state = tempnam(sys_get_temp_dir(),'blocked-');
        try {
            foreach ([1=>'unknown_unit',3=>'unavailable'] as $recipient=>$reason) {
                if ($recipient === 3) $db->insert('unit',['id'=>1,'unit_name'=>'Test']);
                $command = new CancunGasCommand($db,$store,'',$recipient,false,'prod');
                $process = new \ReflectionMethod($command,'processMailbox');
                $output = new BufferedOutput();
                foreach ([false,true] as $apply) {
                    $http = $this->mailbox($messages,$patches,!$apply);
                    self::assertSame(1,$process->invoke($command,$http,'fixture',self::SETTINGS,$apply,$apply,$output,$state));
                    if ($apply) {
                        self::assertStringContainsString($reason,$output->fetch());
                    } else {
                        $total = json_decode($output->fetch(),true,flags:JSON_THROW_ON_ERROR)['total'];
                        self::assertSame(1,$total['blocked']);
                        self::assertSame(2,$total['remain_unread']);
                        self::assertSame(0,$total['mark_only']);
                    }
                    self::assertSame([],$patches);
                    self::assertSame('',file_get_contents($state));
                }
            }
        } finally {
            unlink($state);
        }
    }

    public function testReadFlagCannotBeUsedForPreviewOrDebug(): void
    {
        $db = NotificationDatabase::withRatings();
        foreach ([['prod',false,false],['dev',false,true],['prod',true,true]] as [$env,$debug,$apply]) {
            $tester = new CommandTester(new CancunGasCommand($db,new NotificationStore($db,new NotificationClock()),'',1,$debug,$env));
            self::assertSame(2,$tester->execute(['--utilities'=>true,'--mark-read'=>true,'--apply'=>$apply]));
        }
    }
}

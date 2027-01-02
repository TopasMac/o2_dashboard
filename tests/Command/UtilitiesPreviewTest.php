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
    private const AWS_LINK = ' https://console.aws.amazon.com/billing/home#/bills?year=2026&month=12';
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
                if (!str_contains($url, '$deltatoken=private')) {
                    self::assertStringContainsString('receivedDateTime ge '.self::START,urldecode($url));
                }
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
                if ($preview || !str_starts_with($id,'soft')) self::assertStringContainsString('isRead',$url);
                if (str_starts_with($id,'soft')) self::assertStringContainsString('internetMessageId,hasAttachments',urldecode($url));
                return new MockResponse(json_encode(['id'=>$id]+$messages[$id]));
            }
            return new MockResponse('{"value":[{"id":"f"}]}');
        });
    }

    public function testScheduledRunKeepsIndependentFolderProgressAfterFailedAcknowledgement(): void
    {
        $db = NotificationDatabase::withRatings();
        $db->executeStatement('ALTER TABLE unit ADD COLUMN cfe INTEGER');
        $db->executeStatement('ALTER TABLE unit ADD COLUMN cfe_reference TEXT');
        $dir = sys_get_temp_dir().'/sync-'.bin2hex(random_bytes(8));
        mkdir($dir,0700);
        $command = new CancunGasCommand($db,new NotificationStore($db,new NotificationClock()),$dir.'/config',1,false,'prod');
        $run = new \ReflectionMethod($command,'processFolders');
        $patches = 0;
        $delta = [];
        $http = new MockHttpClient(function ($method,$url) use (&$patches,&$delta,$db) {
            if ($method === 'PATCH') {
                self::assertSame(1,(int)$db->fetchOne('SELECT COUNT(*) FROM notification'));
                self::assertStringEndsWith('/software/messages/aws',$url);
                return new MockResponse('{}',['http_code'=>++$patches === 1 ? 503 : 200]);
            }
            self::assertSame('GET',$method);
            if (!str_contains($url,'/messages/')) {
                $folder = str_contains($url,'Software') ? 'software' : 'utilities';
                return new MockResponse(json_encode(['value'=>[['id'=>$folder]]]));
            }
            $mail = ['id'=>'aws'] + $this->message('invoicing@aws.com','Amazon Web Services Billing Statement Available [Account: 123456789012]','Total in MXN: $12.00'.self::AWS_LINK);
            if (str_contains($url,'/messages/aws?')) return new MockResponse(json_encode($mail));
            $folder = str_contains($url,'/software/') ? 'software' : 'utilities';
            $delta[$folder][] = str_contains($url,'token=next');
            return new MockResponse(json_encode(['value'=>$folder === 'software' ? [$mail] : [],
                '@odata.deltaLink'=>AdministrationGraph::FOLDERS."/$folder/messages/delta?token=next"]));
        });
        try {
            foreach ([1,0] as $expected) {
                self::assertSame($expected,$run->invoke($command,$http,'fixture',self::SETTINGS,true,true,new BufferedOutput()));
                self::assertFileExists($dir.'/utilities-delta-prod.json');
                self::assertSame($expected === 0,is_file($dir.'/software-delta-prod.json'));
            }
            self::assertSame(['utilities'=>[false,true],'software'=>[false,false]],$delta);
            self::assertSame(2,$patches);
        } finally {
            foreach (glob($dir.'/*.json') as $path) unlink($path);
            rmdir($dir);
        }
    }

    public function testSoftwareDefaultsToAwsAndReplaysEligibleMailWhenSwitchesChange(): void
    {
        $db = NotificationDatabase::withRatings();
        $command = new CancunGasCommand($db,new NotificationStore($db,new NotificationClock()),'',1,false,'prod');
        $process = new \ReflectionMethod($command,'processMailbox');
        $messages = [
            'softAws'=>$this->message('invoicing@aws.com','Amazon Web Services Billing Statement Available [Account: 123456789012]',self::AWS_LINK),
            'softMs'=>$this->message('microsoft-noreply@microsoft.com','Your Microsoft invoice ABC is ready'),
            'softChat'=>$this->message('noreply@tm.openai.com','Your ChatGPT invoice for expensing')
                + ['hasAttachments'=>true,'internetMessageId'=>'fixture'],
        ];
        $path = tempnam(sys_get_temp_dir(),'switches-');
        try {
            foreach ([
                [[],false,[]],
                [[],true,['softAws']],
                [['aws'=>false,'microsoft'=>true],true,['softMs']],
                [['aws'=>false,'chatgpt'=>true],true,['softChat']],
                [['aws'=>false],true,[]],
            ] as [$flags,$apply,$expected]) {
                $patches = [];
                $output = new BufferedOutput();
                $settings = $flags ? self::SETTINGS + ['software_providers'=>$flags] : self::SETTINGS;
                $http = $this->mailbox($messages,$patches,!$apply);
                self::assertSame(0,$process->invoke($command,$http,'fixture',$settings,$apply,$apply,$output,$path,true));
                $report = json_decode($output->fetch(),true);
                if (!$apply) {
                    self::assertSame(1,$report['total']['new']);
                    self::assertSame(['AWS'],$report['enabled_providers']);
                } elseif ($expected) {
                    self::assertSame('initial',$report['sync']);
                    self::assertSame(1,$report['created']);
                }
                self::assertSame($expected,$patches);
            }
            self::assertSame(3,(int)$db->fetchOne('SELECT COUNT(*) FROM notification'));
        } finally {
            unlink($path);
        }
    }

    public function testAwsResendsConflictsAndRejectedPeriodsAcrossSyncRuns(): void
    {
        $db = NotificationDatabase::withRatings();
        $command = new CancunGasCommand($db,new NotificationStore($db,new NotificationClock()),'',1,false,'prod');
        $process = new \ReflectionMethod($command,'processMailbox');
        $bill = function ($day,$url,$amount = '12.00') {
            return ['receivedDateTime'=>"2027-{$day}T12:00:00Z"] + $this->message('invoicing@aws.com',
                'Amazon Web Services Billing Statement Available [Account: 123456789012]','Total in MXN: $'.$amount.$url);
        };
        $jan = str_replace(['2026','month=12'],['2027','month=01'],self::AWS_LINK);
        $messages = [
            'softDec'=>$bill('01-01',self::AWS_LINK),
            'softResent'=>$bill('02-01',self::AWS_LINK),
            'softJan'=>$bill('02-02',$jan,'19.00'),
        ];
        $path = tempnam(sys_get_temp_dir(),'aws-test-');
        $run = function ($mail,$apply,$status,$expectedPatches) use ($command,$process,$path) {
            $patches = [];
            $output = new BufferedOutput();
            $http = $this->mailbox($mail,$patches,!$apply);
            self::assertSame($status,$process->invoke($command,$http,'fixture',self::SETTINGS,$apply,$apply,$output,$path,true));
            self::assertSame($expectedPatches,$patches);
            $text = trim($output->fetch());
            self::assertStringNotContainsString('123456789012',$text);
            self::assertStringNotContainsString('amazon.com',$text);
            return json_decode(substr($text,strrpos("
".$text,"
")),true);
        };
        try {
            $conflict = ['softConflict'=>$bill('02-03',self::AWS_LINK,'99.00')];
            $preview = $run($messages+$conflict,false,1,[])['total'];
            self::assertSame(1,$preview['blocked']);
            self::assertSame(4,$preview['remain_unread']);
            $preview = $run($messages,false,0,[])['total'];
            self::assertSame(2,$preview['new']);
            self::assertSame(1,$preview['duplicate']);
            self::assertSame(3,$preview['mark_processed']);
            self::assertSame(0,(int)$db->fetchOne('SELECT COUNT(*) FROM notification'));
            $import = $run($messages,true,0,array_keys($messages));
            self::assertSame($preview['new'],$import['created']);
            self::assertSame($preview['duplicate'],$import['duplicate']);
            $repeat = $run($messages,true,0,array_keys($messages));
            self::assertSame('delta',$repeat['sync']);
            self::assertSame(3,$repeat['duplicate']);
            $cursor = file_get_contents($path);
            $invalid = [
                'softMissing'=>$bill('02-04',''),
                'softBroken'=>$bill('02-04',self::AWS_LINK.'9'),
                'softAmbiguous'=>$bill('02-04',self::AWS_LINK.$jan),
            ];
            $preview = $run($invalid,false,1,[])['total'];
            self::assertSame(3,$preview['remain_unread']);
            self::assertSame(3,$run($invalid,true,1,[])['rejected']);
            self::assertSame(1,$run($conflict,false,1,[])['total']['blocked']);
            $run($messages+$conflict,true,1,[]);
            self::assertSame($cursor,file_get_contents($path));
            self::assertSame(2,(int)$db->fetchOne('SELECT COUNT(*) FROM notification'));
        } finally {
            unlink($path);
        }
    }

    public function testSoftwareSyncAcknowledgesOnlySuccessfulProductionImports(): void
    {
        $db = NotificationDatabase::withRatings();
        $store = new NotificationStore($db,new NotificationClock());
        $prod = new CancunGasCommand($db,$store,'',1,false,'prod');
        $dev = new CancunGasCommand($db,$store,'',1,false,'dev');
        $process = new \ReflectionMethod($prod,'processMailbox');
        $aws = $this->message('invoicing@aws.com','Amazon Web Services Billing Statement Available [Account: 123456789012]','Total in MXN: $12.00'.self::AWS_LINK);
        $chat = $this->message('noreply@tm.openai.com','Your ChatGPT invoice for expensing');
        $messages = [
            'soft1'=>$aws, 'soft2'=>$aws,
            'soft3'=>$this->message('microsoft-noreply@microsoft.com','Your Microsoft invoice ABC is ready','Amount: $10.00 USD',true),
            'soft4'=>$chat + ['hasAttachments'=>true,'internetMessageId'=>'fixture'],
            'old'=>['receivedDateTime'=>'2026-12-28T04:59:59Z']+$aws,
            'other'=>$this->message('invoicing@aws.com','Promotion'),
        ];
        $path = tempnam(sys_get_temp_dir(),'software-');
        $output = new BufferedOutput();
        $patches = [];
        $run = function ($command,$apply,$mark,$mail) use ($process,&$patches,$output,$path) {
            $http = $this->mailbox($mail,$patches,!$apply);
            $settings = self::SETTINGS + ['software_providers'=>['microsoft'=>true,'chatgpt'=>true]];
            return $process->invoke($command,$http,'fixture',$settings,$apply,$mark,$output,$path,true);
        };
        try {
            self::assertSame(0,$run($prod,false,false,$messages));
            $total = json_decode($output->fetch(),true)['total'];
            self::assertSame(3,$total['new']);
            self::assertSame(1,$total['duplicate']);
            self::assertSame(1,$total['already_read']);
            self::assertSame(3,$total['mark_processed']);
            self::assertSame('',file_get_contents($path));
            self::assertSame(0,(int)$db->fetchOne('SELECT COUNT(*) FROM notification'));
            self::assertSame(0,$run($dev,true,true,$messages));
            self::assertSame(0,$run($prod,true,false,$messages));
            self::assertSame([],$patches);
            $checkpoint = file_get_contents($path);
            self::assertSame(1,$run($prod,true,true,['soft5'=>$chat]));
            self::assertSame(1,$run($prod,true,true,['soft6'=>['body'=>['contentType'=>'html','content'=>'Total in MXN: $15.00'.self::AWS_LINK]]+$aws]));
            self::assertSame([],$patches);
            self::assertSame($checkpoint,file_get_contents($path));
            self::assertSame(0,$run($prod,true,true,$messages));
            self::assertSame(['soft1','soft2','soft4'],$patches);
            self::assertSame(3,(int)$db->fetchOne('SELECT COUNT(*) FROM notification'));
        } finally {
            unlink($path);
        }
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

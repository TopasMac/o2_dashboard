<?php

declare(strict_types=1);

namespace App\Tests\Command;

use App\Command\CancunGasCommand;
use App\Service\{NotificationClock, NotificationStore};
use App\Tests\Support\NotificationDatabase;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;
use Symfony\Component\Console\Output\BufferedOutput;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Tester\CommandTester;

final class CancunGasCommandTest extends TestCase
{
    public function testOfflinePreviewAndWrongDatabaseGuard(): void
    {
        $root = sys_get_temp_dir().'/gas-'.bin2hex(random_bytes(8));
        mkdir($root, 0700);
        $sample = $root.'/test.eml';
        $config = $root.'/cancun-gas.json';
        try {
            $contracts = ['10000000001', '10000000002'];
            file_put_contents($config, json_encode(['forwarder' => 'test@example.org', 'contracts' => array_combine($contracts, [10, 11])]));
            $db = NotificationDatabase::create();
            $tester = new CommandTester(new CancunGasCommand($db, new NotificationStore($db, new NotificationClock()), $config, 1));
            // Live access must fail closed with debugging on, mixed sources or a non-dev database.
            self::assertSame(2, $tester->execute(['--utilities' => true]));
            $live = new CommandTester(new CancunGasCommand($db, new NotificationStore($db, new NotificationClock()), $config, 1, false));
            self::assertSame(2, $live->execute(['--utilities' => true, '--apply' => true, '--mark-read' => true]));
            self::assertSame(2, $live->execute(['--utilities' => true, 'eml' => $sample]));
            self::assertSame(1, $live->execute(['--utilities' => true, '--apply' => true]));
            self::assertStringContainsString('owners2_dev', $live->getDisplay());
            foreach ($contracts as $contract) {
                $html = <<<HTML
                    <p>From: Cancun Gas &lt;no-reply@correo.cancungas.com&gt;</p>
                    <p>Contrato Nro: $contract</p>
                    <a href="https://www.cancungas.com/gas_ferozo/recibo_buscar_vista_impresion.php?id=123456">CLICK AQUI PARA VER SU RECIBO</a>
                    <a href="http://www.cancungas.com/gas_ferozo/zona_clientes/welcome_correo.php?id_recibo=123456">CLICK AQUI PARA PAGAR SU RECIBO</a>
                    HTML;
                file_put_contents($sample, "From: Test <test@example.org>\r\nSubject: Fwd: Su Ultimo Recibo\r\n"
                    ."Date: Sat, 28 Nov 2026 21:12:53 -0500\r\nMIME-Version: 1.0\r\n"
                    ."Content-Type: multipart/alternative; boundary=part\r\n\r\n--part\r\nContent-Type: text/plain\r\n\r\nNo links\r\n"
                    ."--part\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n"
                    .quoted_printable_encode($html)."\r\n--part--\r\n");
                self::assertSame(0, $tester->execute(['eml' => $sample]));
                self::assertStringContainsString(substr($contract, -4), $tester->getDisplay());
                self::assertStringNotContainsString('123456', $tester->getDisplay());
            }
            self::assertSame(1, $tester->execute(['eml' => $sample, '--apply' => true]));
            self::assertStringContainsString('owners2_dev', $tester->getDisplay());
            self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM notification'));
        } finally {
            if (is_file($sample)) unlink($sample);
            if (is_file($config)) unlink($config);
            rmdir($root);
        }
    }

    public function testReadPolicyWithMockMailbox(): void
    {
        $db = NotificationDatabase::withRatings();
        $db->insert('unit', ['id' => 1, 'unit_name' => 'Test']);
        $store = new NotificationStore($db, new NotificationClock());
        $statement = [
            'from' => ['emailAddress' => ['address' => 'avisos@campaign.totalplay.com.mx']],
            'subject' => 'Estado De Cuenta Totalplay', 'receivedDateTime' => '2026-12-28T05:00:00Z',
            'isRead' => false, 'body' => ['contentType' => 'html', 'content' =>
                '<p>No. de cuenta: 0000000001 Fecha de corte al 10 de diciembre de 2026 Precio Pronto pago: $669</p><p>Ahorra pagando antes del 05 de enero de 2027</p>
                 <a href="https://click.campaign.totalplay.com.mx/?qs=test">Ver estado de cuenta</a>'],
        ];
        $other = ['id' => 'other', 'receivedDateTime'=>'2026-12-28T05:00:00Z', 'from' => ['emailAddress' => ['address' => 'informacion@totalplay.com.mx']],
            'subject' => 'Estado de Cuenta TOTALPLAY', 'isRead' => false];
        $settings = ['forwarder' => 'test@example.org', 'contracts' => [], 'totalplay' => []];
        foreach (['dev', 'prod', 'prod'] as $index => $env) {
            $patches = [];
            $page = [['id' => 'bill'] + $statement];
            if ($env === 'prod') {
                $page[] = $other;
                $page[] = ['id' => 'already', 'isRead' => true] + $other;
            }
            if ($index === 2) $settings['totalplay']['0000000001'] = 1;
            $http = new MockHttpClient(function ($method, $url, $options) use (&$patches, $page, $env) {
                if ($method === 'PATCH') {
                    self::assertSame(['isRead' => true], json_decode($options['body'], true));
                    self::assertStringContainsString('/mailFolders/f/messages/', $url);
                    $patches[] = basename($url);
                    return new MockResponse('{}');
                }
                self::assertSame('GET', $method);
                if (!str_contains($url, '/messages?')) return new MockResponse('{"value":[{"id":"f"}]}');
                self::assertSame($env === 'prod', str_contains(urldecode($url), 'informacion@totalplay.com.mx'));
                return new MockResponse(json_encode(['value' => $page]));
            });
            $command = new CancunGasCommand($db, $store, '', 1, false, $env);
            $process = new \ReflectionMethod($command, 'processMailbox');
            self::assertSame(0, $process->invoke($command, $http, 'fixture', $settings, true, true, new BufferedOutput()));
            self::assertSame([[], ['other'], ['bill', 'other']][$index], $patches);
            self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM notification'));
        }
    }

    public function testDeltaCheckpointOnlyAdvancesAfterSuccess(): void
    {
        $db = NotificationDatabase::withRatings();
        $db->executeStatement('ALTER TABLE unit ADD COLUMN cfe INTEGER');
        $db->executeStatement('ALTER TABLE unit ADD COLUMN cfe_reference TEXT');
        $command = new CancunGasCommand($db, new NotificationStore($db, new NotificationClock()), '', 1, false);
        $process = new \ReflectionMethod($command, 'processMailbox');
        $state = tempnam(sys_get_temp_dir(), 'delta-test');
        $settings = ['forwarder'=>'test@example.org', 'contracts'=>[]];
        $link = "https://graph.microsoft.com/v1.0/users/0b95e38f-ad38-46ac-a151-ede88ca897e8/mailFolders('f=')/messages/delta?".'$deltatoken=first';
        try {
            foreach (['initial', 'rejected', 'retry', 'remap'] as $run) {
                if ($run === 'remap') $settings['contracts']['123'] = 10;
                $bad = $run === 'rejected';
                $mail = ['id'=>'bad', 'receivedDateTime'=>'2026-12-28T05:00:00Z', 'from'=>['emailAddress'=>['address'=>'cfecontigo@cfe.mx']], 'subject'=>'Aviso de Factura'];
                $http = new MockHttpClient([
                    new MockResponse('{"value":[{"id":"a"}]}'),
                    new MockResponse('{"value":[{"id":"f="}]}'),
                    function ($method, $url) use ($bad, $mail, $run, $link) {
                        if (in_array($run, ['rejected','retry'], true)) self::assertSame($link, rawurldecode($url));
                        else self::assertStringContainsString('$select=', rawurldecode($url));
                        return new MockResponse(json_encode(['value'=>$bad ? [$mail] : [], '@odata.deltaLink'=>$bad ? $link.'bad' : $link]));
                    },
                    new MockResponse(json_encode($mail)),
                ]);
                $before = file_get_contents($state);
                self::assertSame($bad ? 1 : 0, $process->invoke($command, $http, 'fixture', $settings, true, false, new BufferedOutput(), $state));
                if ($bad) self::assertSame($before, file_get_contents($state));
                self::assertSame($link, json_decode(file_get_contents($state), true)['cursor']);
            }
        } finally {
            unlink($state);
        }
    }

    public function testProductionDeltaReadFailureRetriesAndOldMailIsUntouched(): void
    {
        $db = NotificationDatabase::withRatings();
        $db->executeStatement('ALTER TABLE unit ADD COLUMN cfe INTEGER');
        $db->executeStatement('ALTER TABLE unit ADD COLUMN cfe_reference TEXT');
        $command = new CancunGasCommand($db, new NotificationStore($db, new NotificationClock()), '', 1, false, 'prod');
        $process = new \ReflectionMethod($command, 'processMailbox');
        $state = tempnam(sys_get_temp_dir(), 'prod-test');
        $base = 'https://graph.microsoft.com/v1.0/users/0b95e38f-ad38-46ac-a151-ede88ca897e8/mailFolders/f/messages/delta?';
        $mail = ['id'=>'current','subject'=>'Estado de Cuenta TOTALPLAY','isRead'=>false,
            'from'=>['emailAddress'=>['address'=>'informacion@totalplay.com.mx']], 'receivedDateTime'=>'2026-12-28T00:00:00-05:00'];
        $old = ['id'=>'old','receivedDateTime'=>'2026-12-27T23:59:59-05:00'] + $mail;
        try {
            foreach ([503,200,0] as $status) {
                $requests = [];
                $http = new MockHttpClient(function ($method,$url,$options) use ($status,$base,$mail,$old,&$requests) {
                    $requests[] = $method;
                    self::assertStringNotContainsString('/old', $url);
                    if ($method === 'PATCH') {
                        self::assertStringEndsWith('/messages/current', $url);
                        self::assertSame(['isRead'=>true], json_decode($options['body'], true));
                        return new MockResponse('{}',['http_code'=>$status]);
                    }
                    if (str_contains($url, '/messages/delta?')) {
                        if (!$status) self::assertSame($base.'$deltatoken=saved', rawurldecode($url));
                        else self::assertStringContainsString('receivedDateTime ge 2026-12-28T05:00:00Z',urldecode($url));
                        return new MockResponse(json_encode(['value'=>$status ? [$old,$mail] : [],
                            '@odata.deltaLink'=>$base.'$deltatoken=saved']));
                    }
                    if (str_contains($url, '/messages/current')) return new MockResponse(json_encode($mail));
                    return new MockResponse('{"value":[{"id":"f"}]}');
                });
                $result = $process->invoke($command,$http,'fixture',['forwarder'=>'test@example.org'],true,true,new BufferedOutput(),$state);
                self::assertSame($status === 503 ? 1 : 0, $result);
                self::assertSame($status ? 1 : 0, count(array_keys($requests,'PATCH')));
                if ($status === 503) self::assertSame('',file_get_contents($state));
            }
        } finally {
            unlink($state);
        }
    }
}

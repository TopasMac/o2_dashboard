<?php

namespace App\Tests\Service;

use App\Communications\UtilitiesDelta;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;

final class UtilitiesDeltaTest extends TestCase
{
    private const BASE = 'https://graph.microsoft.com/v1.0/users/0b95e38f-ad38-46ac-a151-ede88ca897e8/mailFolders/u/messages/delta?';

    public function testPagesAndExpiredCursor(): void
    {
        $next = self::BASE.'$skiptoken=next';
        $end = self::BASE.'$deltatoken=end';
        $http = new MockHttpClient([
            new MockResponse('{}', ['http_code'=>410]),
            new MockResponse(json_encode(['value'=>[
                ['id'=>'gone','@removed'=>['reason'=>'deleted']],
                ['id'=>'other','subject'=>'Other','from'=>['emailAddress'=>['address'=>'other@example.org']]],
            ],'@odata.nextLink'=>$next])),
            new MockResponse(json_encode(['value'=>[
                ['id'=>'old','receivedDateTime'=>'2026-12-28T04:59:59Z','subject'=>'Aviso de Factura','from'=>['emailAddress'=>['address'=>'cfecontigo@cfe.mx']]],
                ['id'=>'bill','receivedDateTime'=>'2026-12-28T05:00:00Z','subject'=>'Aviso de Factura','from'=>['emailAddress'=>['address'=>'cfecontigo@cfe.mx']]],
            ],'@odata.deltaLink'=>$end])),
            function ($method,$url,$options) {
                self::assertSame('GET',$method);
                self::assertStringContainsString('/messages/bill?', $url);
                return new MockResponse(json_encode(['id'=>'bill','subject'=>'Aviso de Factura',
                    'from'=>['emailAddress'=>['address'=>'cfecontigo@cfe.mx']],
                    'receivedDateTime'=>'2026-12-28T05:00:00Z','body'=>['contentType'=>'html','content'=>'test']]));
            },
        ]);
        $messages = UtilitiesDelta::changes($http,'fixture','u','test@example.org',self::BASE.'$deltatoken=old');
        self::assertSame(['test'],array_column(iterator_to_array($messages),'html'));
        self::assertSame($end,$messages->getReturn());
        self::assertSame(4,$http->getRequestsCount());
    }

    public function testOldBillsAndSecondaryStatementsNeverFetchBodies(): void
    {
        $items = [];
        foreach ([
            ['no_reply@gignetmexico.com','Factura GigNet - 12345RF'],
            ['avisos@campaign.totalplay.com.mx','Estado De Cuenta Totalplay'],
            ['informacion@totalplay.com.mx','Estado de Cuenta TOTALPLAY'],
            ['cfecontigo@cfe.mx','Aviso de Factura'],
            ['test@example.org','Fwd: Su Ultimo Recibo'],
        ] as [$sender,$subject]) {
            $items[] = ['from'=>['emailAddress'=>['address'=>$sender]], 'subject'=>$subject,
                'receivedDateTime'=>'2026-12-27T23:59:59.999-05:00', 'id'=>'old'.count($items)];
        }
        $http = new MockHttpClient([new MockResponse(json_encode(['value'=>$items,'@odata.deltaLink'=>self::BASE.'$deltatoken=next']))]);
        self::assertSame([], iterator_to_array(UtilitiesDelta::changes($http,'fixture','u','test@example.org',null,true)));
        self::assertSame(1,$http->getRequestsCount());
    }

    public function testUnsafeContinuationRejected(): void
    {
        $http = new MockHttpClient([new MockResponse('{"value":[],"@odata.nextLink":"https://example.org/"}')]);
        $this->expectException(\RuntimeException::class);
        iterator_to_array(UtilitiesDelta::changes($http,'fixture','u','test@example.org',null));
    }
}

<?php

namespace App\Tests\Service;

use App\Communications\AdministrationGraph;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;

final class AdministrationGraphTest extends TestCase
{
    public function testOnlyAccountingThenUtilities(): void
    {
        $http = new MockHttpClient(function ($method, $url, $options) {
            self::assertSame('GET', $method);
            self::assertSame(0, $options['max_redirects']);
            $root = 'https://graph.microsoft.com/v1.0/users/0b95e38f-ad38-46ac-a151-ede88ca897e8/mailFolders';
            $first = str_starts_with($url, $root.'?');
            self::assertSame($root.($first ? '' : '/a%2Bb/childFolders'), explode('?', $url)[0]);
            self::assertStringContainsString($first ? 'Accounting' : 'Utilities', urldecode($url));
            return new MockResponse(json_encode(['value' => [['id' => $first ? 'a+b' : 'u']]]));
        });
        self::assertSame('u', AdministrationGraph::utilities($http, 'fixture'));
        self::assertSame(2, $http->getRequestsCount());
    }

    public function testAmbiguousFolderStopsDiscovery(): void
    {
        $this->expectException(\RuntimeException::class);
        AdministrationGraph::utilities(new MockHttpClient(new MockResponse('{"value":[{"id":"one"},{"id":"two"}]}')), 'fixture');
    }

    public function testReceiptPagesExcludeUnrelatedMailAndDoNotFollowExternalLinks(): void
    {
        $path = 'https://graph.microsoft.com/v1.0/users/0b95e38f-ad38-46ac-a151-ede88ca897e8/mailFolders/util/messages';
        $mail = ['from' => ['emailAddress' => ['address' => 'forward@example.test']],
            'subject' => 'Fwd: Su Ultimo Recibo', 'receivedDateTime' => '2026-12-28T05:00:00Z',
            'body' => ['contentType' => 'html', 'content' => '<p>fixture</p>']];
        $http = new MockHttpClient([
            new MockResponse('{"value":[{"id":"a"}]}'),
            new MockResponse('{"value":[{"id":"util"}]}'),
            function ($method, $url, $options) use ($mail, $path) {
                self::assertSame('GET', $method);
                self::assertStringStartsWith($path.'?', $url);
                self::assertSame(0, $options['max_redirects']);
                self::assertStringContainsString('forward@example.test', urldecode($url));
                self::assertStringContainsString('cfecontigo@cfe.mx', urldecode($url));
                self::assertStringContainsString('no_reply@gignetmexico.com', urldecode($url));
                self::assertStringContainsString('Factura GigNet - ', urldecode($url));
                self::assertStringContainsString('Aviso de Factura', urldecode($url));
                self::assertStringContainsString('Su Ultimo Recibo', urldecode($url));
                self::assertStringContainsString('avisos@campaign.totalplay.com.mx', urldecode($url));
                self::assertStringContainsString('Estado De Cuenta Totalplay', urldecode($url));
                self::assertStringNotContainsString('isRead', $url);
                return new MockResponse(json_encode(['value' => [$mail], '@odata.nextLink' => $path.'?$skip=1']));
            },
            new MockResponse(json_encode(['value' => [$mail], '@odata.nextLink' => 'https://example.org/'])),
        ]);
        $messages = AdministrationGraph::receipts($http, 'fixture', 'forward@example.test', true);
        self::assertSame('<p>fixture</p>', $messages->current()['html']);
        $messages->next();
        self::assertSame('forward@example.test', $messages->current()['from']);
        $this->expectException(\RuntimeException::class);
        $messages->next();
    }
}

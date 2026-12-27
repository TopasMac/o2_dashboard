<?php
namespace App\Tests\Service;

use App\Communications\ContactGraph;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;
use PHPUnit\Framework\TestCase;

final class ContactGraphTest extends TestCase
{
    public function testFolderOnly(): void
    {
        $http = new MockHttpClient(function ($method, $url, $options) {
            self::assertSame('GET', $method);
            self::assertSame(ContactGraph::FOLDER.'?$select=id', urldecode($url));
            self::assertSame(0, $options['max_redirects']);
            return new MockResponse('{"id":"fixture"}');
        });
        ContactGraph::verify($http, 'fake');
    }

    public function testWrongMailbox(): void
    {
        $this->expectException(\RuntimeException::class);
        ContactGraph::validateLink('https://graph.microsoft.com/v1.0/users/other/mailFolders/inbox/messages/delta?$skiptoken=x');
    }
}

<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Service\PropertyPhotos\CondoMap;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;

final class CondoMapTest extends TestCase
{
    public function testShortLinkResolvesOnlyThePin(): void
    {
        $http = new MockHttpClient(function ($method, $url, $options) {
            self::assertSame('https://maps.app.goo.gl/Test123', $url);
            self::assertSame(0, $options['max_redirects']);
            return new MockResponse('', ['http_code'=>302, 'response_headers'=>[
                'Location: https://www.google.com/maps/place/Test/@10,20,17z/data=!3d21.1!4d-87.2!16sabc',
            ]]);
        });
        self::assertSame([21.1,-87.2], (new CondoMap($http))->pin('https://maps.app.goo.gl/Test123?share=1'));
        self::assertSame(1, $http->getRequestsCount());
    }

    public function testNoArbitraryHostOrViewportFallback(): void
    {
        $http = new MockHttpClient();
        $map = new CondoMap($http);
        foreach (['https://maps.app.goo.gl.example.org/test','https://maps.app.goo.gl/a/b',
            'https://www.google.com/maps/@10,20,16z','https://maps.google.com/?q=92,190',
            'https://example.com/maps/?q=10,20', null] as $url) {
            self::assertNull($map->pin($url));
        }
        self::assertSame([10.0,20.0], $map->pin('https://maps.google.com/?q=10%2C20'));
        self::assertSame(0, $http->getRequestsCount());
    }
}

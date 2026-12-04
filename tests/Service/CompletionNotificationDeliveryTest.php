<?php
namespace App\Tests\Service;

use App\Service\{CompletionNotificationConfig, CompletionNotificationDelivery};
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpClient\{MockHttpClient, Response\MockResponse};

final class CompletionNotificationDeliveryTest extends TestCase
{
    private string $dir;
    protected function setUp(): void
    {
        $this->dir = sys_get_temp_dir().'/completion-test-'.bin2hex(random_bytes(6)); mkdir($this->dir, 0700);
        file_put_contents($this->dir.'/.env.powerautomate.local', "HAUSIN_PA_ENABLED=1\nHAUSIN_PA_TENANT_ID=11111111-1111-1111-1111-111111111111\nHAUSIN_PA_CLIENT_ID=test\nHAUSIN_PA_CLIENT_SECRET=synthetic-secret\nHAUSIN_PA_TRIGGER_URL=https://test.environment.api.powerplatform.com/invoke\n");
    }
    protected function tearDown(): void { unlink($this->dir.'/.env.powerautomate.local'); rmdir($this->dir); }

    public function testTokenThenAuthenticatedDelivery(): void
    {
        $calls = 0;
        $http = new MockHttpClient(function ($method, $url, $options) use (&$calls) {
            self::assertSame('POST', $method);
            if (++$calls === 1) {
                self::assertStringContainsString('login.microsoftonline.com', $url);
                parse_str($options['body'], $body);
                self::assertSame('https://service.flow.microsoft.com//.default', $body['scope']);
                return new MockResponse('{"access_token":"synthetic-token"}');
            }
            self::assertContains('Authorization: Bearer synthetic-token', $options['headers']);
            self::assertSame('cleaning:42', json_decode($options['body'], true)['event_id']);
            return new MockResponse('{"status":"received"}');
        });
        (new CompletionNotificationDelivery($http, new CompletionNotificationConfig($this->dir, 'dev')))->send(['event_id' => 'cleaning:42']);
        self::assertSame(2, $calls);
        self::assertFalse((new CompletionNotificationConfig($this->dir, 'prod'))->enabled());
        self::assertFalse((new CompletionNotificationConfig($this->dir, 'test'))->enabled());
    }

    public function testServerErrorIsRetryableAndClientErrorIsTerminal(): void
    {
        $config = new CompletionNotificationConfig($this->dir, 'dev');
        foreach ([500 => true, 429 => true, 401 => false, 400 => false] as $status => $retryable) {
            $http = new MockHttpClient([
                new MockResponse('{"access_token":"synthetic-token"}'),
                new MockResponse('{}', ['http_code' => $status]),
            ]);
            try {
                (new CompletionNotificationDelivery($http, $config))->send(['event_id' => 'cleaning:42']);
                self::fail('Expected delivery failure');
            } catch (\App\Service\CompletionDeliveryException $exception) {
                self::assertSame($retryable, $exception->retryable);
            }
        }
    }

    public function testMissingAcknowledgementIsFailure(): void
    {
        $http = new MockHttpClient([new MockResponse('{"access_token":"synthetic-token"}'), new MockResponse('{"status":"failed"}')]);
        $this->expectException(\RuntimeException::class);
        (new CompletionNotificationDelivery($http, new CompletionNotificationConfig($this->dir, 'dev')))->send(['event_id' => 'service_job:42']);
    }
    public function testMalformedAcknowledgementIsTerminal(): void
    {
        $http = new MockHttpClient([
            new MockResponse('{"access_token":"synthetic-token"}'),
            new MockResponse('<html>invalid JSON</html>', ['http_code' => 200]),
        ]);
        $delivery = new CompletionNotificationDelivery($http, new CompletionNotificationConfig($this->dir, 'dev'));

        try {
            $delivery->send(['event_id' => 'cleaning:42']);
            self::fail('Expected malformed acknowledgement to be rejected.');
        } catch (\App\Service\CompletionDeliveryException $exception) {
            self::assertFalse($exception->retryable);
        }
    }
}

<?php
namespace App\Service;

use Symfony\Contracts\HttpClient\Exception\DecodingExceptionInterface;
use Symfony\Contracts\HttpClient\{HttpClientInterface, ResponseInterface};

class CompletionNotificationDelivery
{
    public function __construct(private HttpClientInterface $http, private CompletionNotificationConfig $config) {}

    public function send(array $payload): void
    {
        $v = $this->config->values();
        foreach (['HAUSIN_PA_TENANT_ID', 'HAUSIN_PA_CLIENT_ID', 'HAUSIN_PA_CLIENT_SECRET', 'HAUSIN_PA_TRIGGER_URL'] as $key) {
            if (empty($v[$key])) throw new CompletionDeliveryException(false);
        }
        if (!preg_match('/^[a-f0-9-]{36}$/i', $v['HAUSIN_PA_TENANT_ID'])) throw new CompletionDeliveryException(false);
        $url = parse_url($v['HAUSIN_PA_TRIGGER_URL']);
        if (($url['scheme'] ?? '') !== 'https' || !str_ends_with(strtolower($url['host'] ?? ''), '.environment.api.powerplatform.com') || isset($url['user']) || isset($url['pass'])) throw new CompletionDeliveryException(false);
        $tokenResponse = $this->http->request('POST', 'https://login.microsoftonline.com/'.$v['HAUSIN_PA_TENANT_ID'].'/oauth2/v2.0/token', [
            'body' => ['grant_type' => 'client_credentials', 'client_id' => $v['HAUSIN_PA_CLIENT_ID'], 'client_secret' => $v['HAUSIN_PA_CLIENT_SECRET'], 'scope' => 'https://service.flow.microsoft.com//.default'],
            'timeout' => 10, 'max_duration' => 15, 'max_redirects' => 0,
        ]);
        $this->checkStatus($tokenResponse);
        $token = $tokenResponse->toArray();
        if (empty($token['access_token'])) throw new CompletionDeliveryException(false);
        $response = $this->http->request('POST', $v['HAUSIN_PA_TRIGGER_URL'], [
            'auth_bearer' => $token['access_token'], 'json' => $payload,
            'timeout' => 10, 'max_duration' => 20, 'max_redirects' => 0,
        ]);
        $this->checkStatus($response);
        try {
            $acknowledgement = $response->toArray();
        } catch (DecodingExceptionInterface) {
            throw new CompletionDeliveryException(false);
        }

        if (($acknowledgement['status'] ?? '') !== 'received') {
            throw new CompletionDeliveryException(false);
        }
    }
    private function checkStatus(ResponseInterface $response): void
    {
        $status = $response->getStatusCode();
        if ($status === 200) return;

        $retryAfter = $response->getHeaders(false)['retry-after'][0] ?? '';
        $delay = ctype_digit($retryAfter) ? (int) $retryAfter : max(0, (strtotime($retryAfter) ?: 0) - time());
        throw new CompletionDeliveryException($status === 429 || ($status >= 500 && $status < 600), $delay);
    }
}

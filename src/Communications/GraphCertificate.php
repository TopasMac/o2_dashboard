<?php
namespace App\Communications;

use Symfony\Component\Process\Process;
use Symfony\Contracts\HttpClient\HttpClientInterface;

final class GraphCertificate
{
    private const TOKEN = 'https://login.microsoftonline.com/c8eefc8c-9bb6-4125-a6b1-f4ea7b8e7ee1/oauth2/v2.0/token';

    private static function encode(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    public static function authenticate(HttpClientInterface $http, string $directory, string $clientId): string
    {
        $key = $directory.'/private.pem';
        if (!is_file($key) || is_link($key) || (fileperms($key) & 0077)) {
            throw new \RuntimeException('Check private key permissions.');
        }
        $cert = openssl_x509_read(file_get_contents($directory.'/certificate.pem'));
        $dates = openssl_x509_parse($cert);
        $now = time();
        if ($now < $dates['validFrom_time_t'] || $now >= $dates['validTo_time_t']) {
            throw new \RuntimeException('Certificate outside validity period.');
        }
        $header = ['typ'=>'JWT', 'alg'=>'PS256', 'x5t#S256'=>self::encode(openssl_x509_fingerprint($cert, 'sha256', true))];
        $claims = ['aud'=>self::TOKEN, 'iss'=>$clientId, 'sub'=>$clientId,
            'jti'=>bin2hex(random_bytes(16)), 'nbf'=>$now-30, 'iat'=>$now, 'exp'=>$now+300];
        $input = self::encode(json_encode($header)).'.'.self::encode(json_encode($claims));
        $sign = new Process(['openssl', 'dgst', '-sha256', '-sign', $key,
            '-sigopt', 'rsa_padding_mode:pss', '-sigopt', 'rsa_pss_saltlen:32']);
        $sign->setInput($input);
        $sign->mustRun();
        $response = $http->request('POST', self::TOKEN, ['max_redirects'=>0, 'body'=>[
            'client_id'=>$clientId, 'grant_type'=>'client_credentials',
            'scope'=>'https://graph.microsoft.com/.default',
            'client_assertion_type'=>'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
            'client_assertion'=>$input.'.'.self::encode($sign->getOutput()),
        ]]);
        $token = $response->toArray(false)['access_token'] ?? null;
        if ($response->getStatusCode() !== 200 || !is_string($token) || $token === '') {
            throw new \RuntimeException('Authentication failed.');
        }
        return $token;
    }
}

<?php
namespace App\Communications;

use Symfony\Contracts\HttpClient\HttpClientInterface;

final class ContactGraph
{
    private const CLIENT = '1177e453-e4f5-43e9-853d-582849e650cd';
    public const MAILBOX = 'https://graph.microsoft.com/v1.0/users/9d9967c5-bacf-4950-b477-596ad97090cd';
    public const FOLDER = self::MAILBOX.'/mailFolders/inbox';
    public const DELTA = self::FOLDER.'/messages/delta';

    public static function authenticate(HttpClientInterface $http, string $directory): string
    {
        return GraphCertificate::authenticate($http, $directory, self::CLIENT);
    }

    public static function verify(HttpClientInterface $http, #[\SensitiveParameter] string $token): void
    {
        $response = $http->request('GET', self::FOLDER.'?$select=id', ['auth_bearer'=>$token, 'max_redirects'=>0]);
        if ($response->getStatusCode() !== 200 || empty($response->toArray(false)['id'])) {
            throw new \RuntimeException('Folder check failed.', $response->getStatusCode());
        }
    }

    public static function validateLink(string $url): void
    {
        if (!str_starts_with($url, self::DELTA.'?') || preg_match('/[\x00-\x20#]/', $url)) {
            throw new \RuntimeException('Invalid Inbox checkpoint.');
        }
    }
}

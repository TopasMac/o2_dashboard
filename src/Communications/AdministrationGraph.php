<?php

declare(strict_types=1);

namespace App\Communications;

use App\Service\{Cfe, GigNet, SoftwareExpense, Totalplay};

use Symfony\Contracts\HttpClient\HttpClientInterface;

final class AdministrationGraph
{
    private const CLIENT = '674c2c97-3815-4175-93dc-aa0ce73c05b3';
    public const FOLDERS = 'https://graph.microsoft.com/v1.0/users/0b95e38f-ad38-46ac-a151-ede88ca897e8/mailFolders';

    public static function authenticate(HttpClientInterface $http, string $directory): string
    {
        return GraphCertificate::authenticate($http, $directory, self::CLIENT);
    }

    public static function utilities(HttpClientInterface $http, #[\SensitiveParameter] string $token): string
    {
        return self::accountingFolder($http, $token, 'Utilities');
    }

    public static function softwareFolder(HttpClientInterface $http, #[\SensitiveParameter] string $token): string
    {
        return self::accountingFolder($http, $token, 'Software');
    }

    private static function accountingFolder(HttpClientInterface $http, #[\SensitiveParameter] string $token, string $name): string
    {
        $url = self::FOLDERS;
        foreach (['Accounting', $name] as $folder) {
            $response = $http->request('GET', $url, [
                'auth_bearer' => $token, 'max_redirects' => 0,
                'query' => ['$select' => 'id', '$filter' => "displayName eq '$folder'", '$top' => 2],
            ]);
            if ($response->getStatusCode() !== 200) {
                throw new \RuntimeException("Cannot read $folder metadata.", $response->getStatusCode());
            }
            $page = $response->toArray(false);
            if (count($page['value'] ?? []) !== 1 || isset($page['@odata.nextLink']) || empty($page['value'][0]['id'])) {
                throw new \RuntimeException("Missing or ambiguous $folder folder.");
            }
            $id = $page['value'][0]['id'];
            $url = self::FOLDERS.'/'.rawurlencode($id).'/childFolders';
        }
        return $id;
    }

    public static function markRead(HttpClientInterface $http, #[\SensitiveParameter] string $token, array $mail): void
    {
        if ($mail['isRead'] !== false) return;
        if (empty($mail['folder']) || empty($mail['id'])) throw new \RuntimeException('Missing message identity.');
        $url = self::FOLDERS.'/'.rawurlencode($mail['folder']).'/messages/'.rawurlencode($mail['id']);
        $response = $http->request('PATCH', $url, [
            'auth_bearer' => $token, 'max_redirects' => 0, 'json' => ['isRead' => true],
        ]);
        if ($response->getStatusCode() !== 200) {
            throw new \RuntimeException('Mark read failed.', $response->getStatusCode());
        }
    }

    /** Server-side filter covers read and unread forwards, including messages moved into Utilities later. */
    public static function receipts(HttpClientInterface $http, #[\SensitiveParameter] string $token, string $forwarder, bool $includeTotalplay = false, bool $acknowledge = false): \Generator
    {
        if (!filter_var($forwarder, FILTER_VALIDATE_EMAIL)) {
            throw new \InvalidArgumentException('Missing forwarding address.');
        }
        $folder = self::utilities($http, $token);
        $sender = str_replace("'", "''", $forwarder);
        $filter = "from/emailAddress/address eq '$sender' and contains(subject,'Su Ultimo Recibo')";
        $filter = "($filter) or (from/emailAddress/address eq '".Cfe::SENDER."' and subject eq '".Cfe::SUBJECT."')";
        $filter = "($filter) or (from/emailAddress/address eq '".GigNet::SENDER."' and startswith(subject,'Factura GigNet - '))";
        if ($includeTotalplay) {
            $filter = "($filter) or (from/emailAddress/address eq '".Totalplay::SENDER."' and subject eq '".Totalplay::SUBJECT."')";
        }
        if ($acknowledge) {
            $filter = "($filter) or (from/emailAddress/address eq '".Totalplay::SECOND_SENDER."' and subject eq 'Estado de Cuenta TOTALPLAY')";
        }
        yield from self::messages($http, $token, $folder, $filter, $acknowledge);
    }

    public static function software(HttpClientInterface $http, #[\SensitiveParameter] string $token, array $settings = []): \Generator
    {
        $providers = SoftwareExpense::enabledProviders($settings);
        if (!$providers) return;
        $folder = self::softwareFolder($http, $token);
        $filter = implode(' or ', array_map(
            fn ($provider) => "from/emailAddress/address eq '".SoftwareExpense::SENDERS[$provider]."'", $providers
        ));
        foreach (self::messages($http, $token, $folder, $filter, false, true) as $mail) {
            if (in_array(SoftwareExpense::provider($mail['from']), $providers, true)) yield $mail;
        }
    }

    private static function messages(HttpClientInterface $http, #[\SensitiveParameter] string $token, string $folder, string $filter, bool $acknowledge, bool $software = false): \Generator
    {
        $path = self::FOLDERS.'/'.rawurlencode($folder).'/messages?';
        $url = $path.http_build_query([
            '$filter' => "receivedDateTime ge ".UtilitiesDelta::ACTIVATION." and ($filter)",
            '$select' => ($acknowledge ? 'id,isRead,' : '').($software ? 'internetMessageId,hasAttachments,' : '').'from,subject,receivedDateTime,body',
            '$top' => 25,
        ], '', '&', PHP_QUERY_RFC3986);
        $seen = [];
        while ($url !== null) {
            if (!is_string($url) || !str_starts_with($url, $path) || preg_match('/[\x00-\x20#]/', $url) || isset($seen[$url])) {
                throw new \RuntimeException('Invalid Utilities page.');
            }
            $seen[$url] = true;
            $response = $http->request('GET', $url, [
                'auth_bearer' => $token, 'max_redirects' => 0,
                'headers' => ['Prefer' => 'outlook.body-content-type="html"'],
            ]);
            if ($response->getStatusCode() !== 200) {
                throw new \RuntimeException('Receipt query failed.', $response->getStatusCode());
            }
            $page = $response->toArray(false);
            if (!is_array($page['value'] ?? null)) {
                throw new \RuntimeException('Invalid Utilities response.');
            }
            foreach ($page['value'] as $message) {
                if (!UtilitiesDelta::eligible($message)) continue;
                yield [
                    ...($software ? ['internetMessageId' => $message['internetMessageId'] ?? null, 'hasAttachments' => $message['hasAttachments'] ?? false] : []),
                    'folder' => $folder, 'id' => $message['id'] ?? '', 'isRead' => $message['isRead'] ?? null,
                    'from' => $message['from']['emailAddress']['address'] ?? '',
                    'subject' => $message['subject'] ?? '',
                    'received_at' => $message['receivedDateTime'] ?? '',
                    'html' => ($message['body']['contentType'] ?? '') === 'html' ? ($message['body']['content'] ?? '') : '',
                ];
            }
            $url = $page['@odata.nextLink'] ?? null;
        }
    }
}

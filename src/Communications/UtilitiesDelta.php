<?php

declare(strict_types=1);

namespace App\Communications;

use App\Service\{Cfe, GigNet, SoftwareExpense, Totalplay};
use Symfony\Contracts\HttpClient\HttpClientInterface;

final class UtilitiesDelta
{
    // Midnight in America/Cancun. The mailbox receipt timestamp controls eligibility.
    public const ACTIVATION = '2026-12-28T05:00:00Z';

    public static function eligible(array $message): bool
    {
        $received = $message['receivedDateTime'] ?? '';
        if (!preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/D', $received)) {
            throw new \RuntimeException('Missing or invalid receipt timestamp.');
        }
        return new \DateTimeImmutable($received) >= new \DateTimeImmutable(self::ACTIVATION);
    }

    private static function matches(array $item, string $forwarder, bool $markRead, ?array $providers): bool
    {
        $subject = trim($item['subject'] ?? '');
        if ($providers !== null) {
            $sender = $item['from']['emailAddress']['address'] ?? '';
            return in_array(SoftwareExpense::provider($sender), $providers, true) && SoftwareExpense::matches($sender, $subject);
        }
        return match (strtolower($item['from']['emailAddress']['address'] ?? '')) {
            GigNet::SENDER => (bool) preg_match(GigNet::SUBJECT, $subject),
            Cfe::SENDER => !strcasecmp($subject, Cfe::SUBJECT),
            Totalplay::SECOND_SENDER => $markRead && !strcasecmp($subject, 'Estado de Cuenta TOTALPLAY'),
            Totalplay::SENDER => !strcasecmp($subject, Totalplay::SUBJECT),
            strtolower($forwarder) => (bool) preg_match('/^(?:fwd?:\s*)*su ultimo recibo$/i', $subject),
            default => false,
        };
    }

    private static function validate(string $url, string $folder): void
    {
        $path = rawurldecode(explode('?', $url, 2)[0]);
        $base = AdministrationGraph::FOLDERS;
        if (!str_starts_with($url, 'https://graph.microsoft.com/v1.0/') || !str_contains($url, '?')
            || preg_match('/[\x00-\x20#]/', $url)
            || !in_array($path, ["$base/$folder/messages/delta", $base."('$folder')/messages/delta"], true)) {
            throw new \RuntimeException('Invalid Utilities delta URL.');
        }
    }

    /** Yield matching messages only. The caller commits the returned link after all imports succeed. */
    public static function changes(HttpClientInterface $http, #[\SensitiveParameter] string $token, string $folder,
        string $forwarder, #[\SensitiveParameter] ?string $cursor, bool $markRead = false, ?array $providers = null): \Generator
    {
        $software = $providers !== null;
        if (!$software && !filter_var($forwarder, FILTER_VALIDATE_EMAIL)) throw new \InvalidArgumentException('Missing forwarder.');
        $root = AdministrationGraph::FOLDERS.'/'.rawurlencode($folder).'/messages';
        $initial = $root.'/delta?$select=id,from,subject,receivedDateTime&$filter='
            .rawurlencode('receivedDateTime ge '.self::ACTIVATION);
        $url = $cursor ?? $initial;
        $options = ['auth_bearer'=>$token, 'max_redirects'=>0];
        $seen = [];
        while (true) {
            self::validate($url, $folder);
            if (isset($seen[$url])) throw new \RuntimeException('Repeated Utilities page.');
            $seen[$url] = true;
            $response = $http->request('GET', $url, $options + ['headers'=>['Prefer'=>'odata.maxpagesize=100']]);
            $status = $response->getStatusCode();
            if ($cursor !== null && ($status === 410 || (in_array($status, [400,404], true)
                && strtolower($response->toArray(false)['error']['code'] ?? '') === 'syncstatenotfound'))) {
                $cursor = null;
                $url = $initial;
                $seen = [];
                continue;
            }
            if ($status !== 200) throw new \RuntimeException('Delta query failed.', $status);
            $page = $response->toArray(false);
            if (!is_array($page['value'] ?? null) || isset($page['@odata.nextLink']) === isset($page['@odata.deltaLink'])) {
                throw new \RuntimeException('Incomplete Utilities page.');
            }
            foreach ($page['value'] as $item) {
                if (isset($item['@removed'])) continue;
                if (isset($item['receivedDateTime']) && !self::eligible($item)) continue;
                if (isset($item['from'], $item['subject']) && !self::matches($item, $forwarder, $markRead, $providers)) continue;
                if (empty($item['id'])) throw new \RuntimeException('Missing message ID.');
                $detail = $http->request('GET', $root.'/'.rawurlencode($item['id']).'?$select=id,from,subject,receivedDateTime,body'.($software ? ',internetMessageId,hasAttachments' : '').($markRead ? ',isRead' : ''),
                    $options + ['headers'=>['Prefer'=>'outlook.body-content-type="html"']]);
                if ($detail->getStatusCode() === 404) continue;
                if ($detail->getStatusCode() !== 200) throw new \RuntimeException('Message query failed.', $detail->getStatusCode());
                $message = $detail->toArray(false);
                if (($message['id'] ?? null) !== $item['id']) throw new \RuntimeException('Unexpected message.');
                if (!self::eligible($message) || !self::matches($message, $forwarder, $markRead, $providers)) continue;
                if ($markRead && !is_bool($message['isRead'] ?? null)) throw new \RuntimeException('Missing message read state.');
                yield [
                    ...($software ? ['internetMessageId'=>$message['internetMessageId'] ?? null, 'hasAttachments'=>$message['hasAttachments'] ?? false] : []),
                    'folder'=>$folder, 'id'=>$message['id'], 'isRead'=>$message['isRead'] ?? null,
                    'from'=>$message['from']['emailAddress']['address'], 'subject'=>$message['subject'],
                    'received_at'=>$message['receivedDateTime'] ?? '',
                    'html'=>strtolower($message['body']['contentType'] ?? '') === 'html' ? $message['body']['content'] : '',
                ];
            }
            if (isset($page['@odata.deltaLink'])) {
                self::validate($page['@odata.deltaLink'], $folder);
                return $page['@odata.deltaLink'];
            }
            $url = $page['@odata.nextLink'];
        }
    }
}

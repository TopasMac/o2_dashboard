<?php

declare(strict_types=1);

namespace App\Service;

final class SoftwareExpense
{
    public const SENDERS = [
        'AWS' => 'invoicing@aws.com',
        'Microsoft' => 'microsoft-noreply@microsoft.com',
        'ChatGPT' => 'noreply@tm.openai.com',
    ];

    public static function enabledProviders(array $settings): array
    {
        $defaults = ['aws'=>true, 'microsoft'=>false, 'chatgpt'=>false];
        $flags = array_key_exists('software_providers', $settings) ? $settings['software_providers'] : [];
        if (!is_array($flags) || array_diff_key($flags, $defaults) || array_filter($flags, fn ($v) => !is_bool($v))) {
            throw new \InvalidArgumentException('Invalid software provider switches.');
        }
        $flags += $defaults;
        return array_values(array_filter(array_keys(self::SENDERS), fn ($name) => $flags[strtolower($name)]));
    }

    public static function provider(string $sender): ?string
    {
        return array_search(strtolower($sender), self::SENDERS, true) ?: null;
    }

    private const AWS = '/^Amazon Web Services Billing Statement Available \[Account: (\d{12})\]$/iD';
    private const MICROSOFT = '/^Your Microsoft invoice ([A-Z0-9-]+) is ready$/iD';

    public static function matches(string $sender, string $subject, ?array &$match = null): bool
    {
        return match (self::provider($sender)) {
            'AWS' => (bool) preg_match(self::AWS, trim($subject), $match),
            'Microsoft' => (bool) preg_match(self::MICROSOFT, trim($subject), $match),
            'ChatGPT' => !strcasecmp(trim($subject), 'Your ChatGPT invoice for expensing'),
            default => false,
        };
    }

    public static function parse(array $mail): ?array
    {
        if (!self::matches($mail['from'], $mail['subject'], $match)) return null;
        $provider = self::provider($mail['from']);
        $received = new \DateTimeImmutable($mail['received_at']);
        $text = preg_replace('/\s+/u', ' ', html_entity_decode(
            strip_tags(str_replace('<', ' <', $mail['html'])), ENT_QUOTES | ENT_HTML5, 'UTF-8'
        ));

        if ($provider === 'AWS') {
            $key = $match[1].':'.$received->setTimezone(new \DateTimeZone('UTC'))->format('Y-m');
            $summary = self::amount($text, 'Total in', 'Statement available');
            if (stripos($text, 'we will automatically charge') !== false) {
                $summary .= ' · Automatic payment';
            }
        } elseif ($provider === 'Microsoft') {
            $key = strtoupper($match[1]);
            $summary = self::amount($text, 'Amount', 'Invoice available');
        } elseif ($provider === 'ChatGPT') {
            if (empty($mail['hasAttachments']) || empty($mail['internetMessageId'])) return null;
            $key = $mail['internetMessageId'];
            $summary = 'Invoice attached in Outlook';
        } else {
            return null;
        }

        return [
            'source' => 'software', 'notification_type' => 'software_expense',
            'external_id' => hash('sha256', $provider.':'.$key),
            'provider' => $provider, 'summary' => $summary, 'action_url' => null,
            ...($provider === 'AWS' ? ['billing_period' => self::awsPeriod($mail['html'])] : []),
            'received_at' => $received->setTimezone(new \DateTimeZone('UTC'))->format(DATE_ATOM),
        ];
    }

    private static function awsPeriod(string $html): ?string
    {
        // AWS also prints this URL as plain text between line breaks.
        $html = html_entity_decode($html, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $pattern = '~(?:^|[\s>"\'])https://console\.aws\.amazon\.com/billing/home\#/bills\?([^\s<>"\']+)~';
        preg_match_all($pattern, $html, $matches);
        foreach ($matches[1] as $query) {
            parse_str($query, $params);
            $year = $params['year'] ?? null;
            $month = $params['month'] ?? null;
            if (is_string($year) && preg_match('/^20\d{2}$/D', $year)
                && is_string($month) && preg_match('/^(?:0?[1-9]|1[0-2])$/D', $month)) {
                return \DateTimeImmutable::createFromFormat('!Y-n', "$year-$month")->format('F Y');
            }
        }
        return null;
    }

    private static function amount(string $text, string $label, string $fallback): string
    {
        $number = '\$\s*((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?!\d)';
        if ($label === 'Total in' && preg_match('/Total in (MXN|USD)\s*:\s*'.$number.'/i', $text, $m)) {
            return '$'.$m[2].' '.strtoupper($m[1]);
        }
        if ($label === 'Amount' && preg_match('/Amount\s*:\s*'.$number.'\s*(USD|MXN)\b/i', $text, $m)) {
            return '$'.$m[1].' '.strtoupper($m[2]);
        }
        return $fallback;
    }
}

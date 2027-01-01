<?php

declare(strict_types=1);

namespace App\Service;

final class Totalplay
{
    public const SECOND_SENDER = 'informacion@totalplay.com.mx';
    public const SENDER = 'avisos@campaign.totalplay.com.mx';
    public const SUBJECT = 'Estado De Cuenta Totalplay';
    private const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
        'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

    public static function parse(array $mail, array $accounts): array
    {
        if (strtolower($mail['from'] ?? '') !== self::SENDER || strcasecmp($mail['subject'] ?? '', self::SUBJECT)
            || empty($mail['received_at']) || empty($mail['html']) || strlen($mail['html']) > 1000000) {
            throw new \InvalidArgumentException('Unexpected Totalplay message.');
        }
        $doc = new \DOMDocument();
        $doc->loadHTML('<?xml encoding="UTF-8">'.$mail['html'], LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        $text = preg_replace('/\s+/u', ' ', html_entity_decode(preg_replace('/<[^>]*>/', ' ', $mail['html']), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        if (preg_match_all('/No\. de cuenta: *(\d{10})\b/i', $text, $accountsFound) !== 1
            || preg_match_all('/fecha de corte al (\d{1,2}) de ([a-z]+) de (\d{4})\b/i', $text, $dates) !== 1
            || preg_match_all('/Ahorra pagando antes del (\d{1,2}) de ([a-z]+) de (\d{4})\b/i', $text, $deadline) !== 1
            || preg_match_all('/Precio Pronto pago: *\$ *((?:\d{1,3}(?:,\d{3}){1,2}|\d{1,8}))(?:\.(\d{2}))?(?= |$)/i', $text, $prices) !== 1) {
            throw new \InvalidArgumentException('Missing or ambiguous Totalplay statement fields.');
        }
        $account = $accountsFound[1][0];
        $unit = $accounts[$account] ?? null;
        if (array_key_exists($account, $accounts) && (!is_int($unit) || $unit < 1)) {
            throw new \InvalidArgumentException('Unmapped Totalplay unit configuration.');
        }
        $cutoff = self::date($dates);
        $due = self::date($deadline);
        $cents = (int) str_replace(',', '', $prices[1][0]) * 100 + (int) $prices[2][0];
        $link = null;
        foreach ($doc->getElementsByTagName('a') as $anchor) {
            if (strcasecmp(trim(preg_replace('/\s+/u', ' ', $anchor->textContent)), 'Ver estado de cuenta')) continue;
            $href = $anchor->getAttribute('href');
            if ($link !== null || !preg_match('~^https://click\.campaign\.totalplay\.com\.mx/\?qs=[A-Za-z0-9_-]{1,1900}$~D', $href)) {
                throw new \InvalidArgumentException('Invalid or repeated Totalplay link.');
            }
            $link = $href;
        }
        if (!$link) throw new \InvalidArgumentException('Missing Totalplay link.');

        return [
            'source' => 'totalplay', 'notification_type' => 'totalplay_statement',
            'external_id' => hash('sha256', $account.':'.$cutoff), 'unit_id' => $unit,
            ...($unit === null ? ['contract' => $account] : []),
            'cutoff' => $cutoff, 'amount_cents' => $cents, 'action_url' => $link,
            'due_date' => $due, 'due_label' => 'Due: '.substr($due, 8, 2).'/'.substr($due, 5, 2),
            'amount_label' => '$'.number_format($cents / 100, $cents % 100 ? 2 : 0, '.', ','),
            'received_at' => (new \DateTimeImmutable($mail['received_at']))->setTimezone(new \DateTimeZone('UTC'))->format(DATE_ATOM),
        ];
    }

    private static function date(array $dates): string
    {
        $day = (int) $dates[1][0];
        $month = array_search(strtolower($dates[2][0]), self::MONTHS, true);
        $year = (int) $dates[3][0];
        if ($month === false || !checkdate($month + 1, $day, $year)) {
            throw new \InvalidArgumentException('Invalid Totalplay date.');
        }
        return sprintf('%04d-%02d-%02d', $year, $month + 1, $day);
    }
}

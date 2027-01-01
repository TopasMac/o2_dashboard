<?php

declare(strict_types=1);

namespace App\Service;

final class GigNet
{
    private const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
        'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    public const SENDER = 'no_reply@gignetmexico.com';
    public const SUBJECT = '/^Factura GigNet - ([0-9]{1,16}RF)$/iD';

    public static function parse(array $mail, array $accounts): array
    {
        if (strtolower($mail['from'] ?? '') !== self::SENDER
            || !preg_match(self::SUBJECT, trim($mail['subject'] ?? ''), $subject)
            || empty($mail['received_at']) || empty($mail['html']) || strlen($mail['html']) > 1000000) {
            throw new \InvalidArgumentException('Unexpected GigNet message.');
        }
        $account = strtoupper($subject[1]);
        $unit = $accounts[$account] ?? null;
        if (array_key_exists($account, $accounts) && (!is_int($unit) || $unit < 1)) {
            throw new \InvalidArgumentException('Invalid GigNet unit mapping.');
        }
        $doc = new \DOMDocument();
        $doc->loadHTML('<?xml encoding="UTF-8">'.$mail['html'], LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        $text = preg_replace('/\s+/u', ' ', html_entity_decode(preg_replace('/<[^>]*>/', ' ', $mail['html']), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        if (preg_match_all('~\bCXC/\d{4}/\d{1,16}\b~', $text, $invoice) !== 1
            || preg_match_all('/Monto a pagar\s*:\s*\$\s*(\d{1,8}|\d{1,3}(?:,\d{3}){1,2})\.(\d{2})(?= |$)/i', $text, $amount) !== 1) {
            throw new \InvalidArgumentException('Missing or ambiguous GigNet invoice or amount.');
        }
        $cents = (int) str_replace(',', '', $amount[1][0]) * 100 + (int) $amount[2][0];
        if (preg_match_all('/Fecha l[ií]mite de pago\s*:\s*(\d{1,2}) de ([a-z]+) del? (\d{4})\b/iu', $text, $dates) !== 1) {
            throw new \InvalidArgumentException('Missing or ambiguous GigNet payment deadline.');
        }
        $day = (int) $dates[1][0];
        $month = array_search(strtolower($dates[2][0]), self::MONTHS, true);
        $year = (int) $dates[3][0];
        if ($month === false || !checkdate($month + 1, $day, $year)) {
            throw new \InvalidArgumentException('Invalid GigNet payment deadline.');
        }
        $link = null;
        foreach ($doc->getElementsByTagName('a') as $anchor) {
            if (strcasecmp(trim(preg_replace('/\s+/u', ' ', $anchor->textContent)), 'Link de pago')) continue;
            $href = $anchor->getAttribute('href');
            if ($link !== null || !preg_match('~^https://u111759153\.ct\.sendgrid\.net/ls/click\?upn=[A-Za-z0-9._-]{1,1900}$~D', $href)) {
                throw new \InvalidArgumentException('Invalid or repeated GigNet payment link.');
            }
            $link = $href;
        }
        if (!$link) throw new \InvalidArgumentException('Missing GigNet payment link.');

        return [
            'source'=>'gignet', 'notification_type'=>'gignet_invoice', 'unit_id'=>$unit,
            ...($unit === null ? ['contract'=>$account] : []),
            'external_id'=>hash('sha256', $account.':'.$invoice[0][0]),
            'due_date'=>sprintf('%04d-%02d-%02d', $year, $month + 1, $day),
            'due_label'=>sprintf('Due: %02d/%02d', $day, $month + 1),
            'amount_cents'=>$cents, 'amount_label'=>'$'.number_format($cents / 100, 2, '.', ','),
            'action_url'=>$link,
            'received_at'=>(new \DateTimeImmutable($mail['received_at']))->setTimezone(new \DateTimeZone('UTC'))->format(DATE_ATOM),
        ];
    }
}

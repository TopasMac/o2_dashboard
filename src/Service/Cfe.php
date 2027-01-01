<?php

declare(strict_types=1);

namespace App\Service;

final class Cfe
{
    public const SENDER = 'cfecontigo@cfe.mx';
    public const SUBJECT = 'Aviso de Factura';
    private const TRACKER = 'https://acs-ussc-dev-mtcfe-01.action.azurecomm.net/api/v2/a/c?';
    private const PDF = 'https://app.cfe.mx/Aplicaciones/OTROS/ConfirmacionAccesoServicios/DescargaFacturas.aspx?';

    /** An explicit false suppresses a retired service. Ambiguous matches remain unknown. */
    public static function mapping(iterable $units, array $overrides): array
    {
        $map = [];
        foreach ($units as $row) {
            $number = preg_replace('/\s+/', '', $row['cfe_reference']);
            $map[$number] = array_key_exists($number, $map) ? null : (int) $row['id'];
        }
        foreach ($overrides as $number => $unit) {
            if (!preg_match('/^\d{12}$/D', (string) $number) || ($unit !== false && (!is_int($unit) || $unit < 1))) {
                throw new \InvalidArgumentException('Invalid CFE configuration.');
            }
            $map[$number] = $unit;
        }
        return $map;
    }

    public static function parse(array $mail, array $map): array
    {
        if (strtolower($mail['from']) !== self::SENDER || strcasecmp(trim($mail['subject']), self::SUBJECT)
            || empty($mail['received_at']) || empty($mail['html']) || strlen($mail['html']) > 1000000) {
            throw new \InvalidArgumentException('Unexpected CFE message.');
        }
        $doc = new \DOMDocument();
        $doc->loadHTML('<?xml encoding="UTF-8">'.$mail['html'], LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        $xpath = new \DOMXPath($doc);
        $tables = $xpath->query('//table[.//tr/*[1][normalize-space(.)="SERVICIO(S):"]]');
        $events = [];
        $found = false;
        foreach ($tables as $table) {
            $header = false;
            foreach ($xpath->query('./tr|./thead/tr|./tbody/tr', $table) as $row) {
                $cells = $xpath->query('./td|./th', $row);
                $number = trim($cells->item(0)?->textContent ?? '');
                if (!$header) {
                    $header = $number === 'SERVICIO(S):' && trim($cells->item(1)?->textContent ?? '') === 'PDF';
                    continue;
                }
                if (!preg_match('/^\d{12}$/D', $number) || $cells->length < 2) {
                    throw new \InvalidArgumentException('Invalid CFE service row.');
                }
                $found = true;
                $unit = $map[$number] ?? null;
                if ($unit === false) continue;
                $links = $xpath->query('.//a[@href]', $cells->item(1));
                $url = $links->length === 1 ? $links->item(0)->getAttribute('href') : '';
                if (str_starts_with($url, self::TRACKER)) {
                    parse_str(substr($url, strlen(self::TRACKER)), $wrapper);
                    $url = $wrapper['url'] ?? '';
                }
                if (!is_string($url) || !str_starts_with($url, self::PDF) || strlen($url) > 2048
                    || !preg_match('/^rpu=(\d{12})&serie=([a-zA-Z0-9]+)&folio=([a-zA-Z0-9]+)&hash=[a-zA-Z0-9]+&ta=1&idC=\d+&idA=\d+$/D', substr($url, strlen(self::PDF)), $parts)
                    || $parts[1] !== $number) {
                    throw new \InvalidArgumentException('Missing or mismatched CFE PDF.');
                }
                $events[] = [
                    'source'=>'cfe', 'notification_type'=>'cfe_invoice', 'unit_id'=>$unit, 'contract'=>$number,
                    'external_id'=>hash('sha256', $number.':'.$parts[2].':'.$parts[3]), 'action_url'=>$url,
                    'received_at'=>(new \DateTimeImmutable($mail['received_at']))->setTimezone(new \DateTimeZone('UTC'))->format(DATE_ATOM),
                ];
            }
        }
        if (!$found) throw new \InvalidArgumentException('No CFE service rows.');
        return $events;
    }
}

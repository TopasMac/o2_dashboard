<?php

declare(strict_types=1);

namespace App\Service;

/** Parse only forwarded HTML. Never fetch a URL supplied by a message. */
final class CancunGas
{
    private const BASE = 'www.cancungas.com/gas_ferozo/';
    private const VIEW = self::BASE.'recibo_buscar_vista_impresion.php?id=';
    private const PAY = self::BASE.'zona_clientes/welcome_correo.php?id_recibo=';

    public static function parse(array $mail, string $forwarder, array $contracts): array
    {
        if (!filter_var($forwarder, FILTER_VALIDATE_EMAIL) || strcasecmp($mail['from'], $forwarder)
            || !preg_match('/^(?:fwd?:\s*)*su ultimo recibo$/i', trim($mail['subject']))
            || empty($mail['received_at']) || !$mail['html'] || strlen($mail['html']) > 1000000) {
            throw new \InvalidArgumentException('Expected a forwarded Cancun Gas HTML receipt.');
        }
        $doc = new \DOMDocument();
        $doc->loadHTML('<?xml encoding="UTF-8">'.$mail['html'], LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        $text = $doc->textContent;
        if (!str_contains(strtolower($text), 'no-reply@correo.cancungas.com')
            || preg_match_all('/Contrato\s+Nro\s*:\s*([0-9]{1,24})(?![0-9])/iu', $text, $matches) !== 1) {
            throw new \InvalidArgumentException('Missing provider or missing or ambiguous contract.');
        }
        $contract = $matches[1][0];
        $unitId = $contracts[$contract] ?? null;
        if (array_key_exists($contract, $contracts) && (!is_int($unitId) || $unitId < 1)) {
            throw new \InvalidArgumentException('Expected a positive unit ID for this contract.');
        }
        $links = [];
        $ids = [];
        foreach ($doc->getElementsByTagName('a') as $anchor) {
            $label = strtoupper(trim(preg_replace('/\s+/u', ' ', $anchor->textContent)));
            $path = match ($label) {
                'CLICK AQUI PARA VER SU RECIBO' => self::VIEW,
                'CLICK AQUI PARA PAGAR SU RECIBO' => self::PAY,
                default => null,
            };
            if (!$path) continue;
            $scheme = $path === self::PAY ? 'https?' : 'https';
            $href = $anchor->getAttribute('href');
            if (isset($ids[$path]) || !preg_match('~^'.$scheme.'://'.preg_quote($path, '~').'([0-9]{1,20})$~D', $href, $parts)) {
                throw new \InvalidArgumentException('Invalid or repeated Cancun Gas link.');
            }
            $ids[$path] = $parts[1];
            $links[$path] = $href;
        }
        if (count($ids) !== 2 || $ids[self::VIEW] !== $ids[self::PAY]) {
            throw new \InvalidArgumentException('Missing links or mismatched receipt IDs.');
        }
        $id = $ids[self::VIEW];
        return [
            'source' => 'cancun_gas', 'notification_type' => 'gas_receipt',
            'external_id' => $contract.':'.$id, 'contract' => $contract, 'unit_id' => $unitId,
            'action_url' => $links[self::VIEW], 'payment_url' => $links[self::PAY],
            'received_at' => (new \DateTimeImmutable($mail['received_at']))->setTimezone(new \DateTimeZone('UTC'))->format(DATE_ATOM),
        ];
    }
}

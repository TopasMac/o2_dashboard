<?php

namespace App\Service;

/** Domain-independent occurrence identities; add other alert families explicitly later. */
final class ServiceAlertIdentity
{
    public static function forAlert(array $alert): string
    {
        $kind = $alert['type'] === 'service-payment-mismatch' ? 'mismatch' : 'missing';
        $key = sprintf('service-payment:%s:%s:%d:%s', $kind, strtolower($alert['service']), $alert['unitId'], $alert['yearMonth']);
        if ($kind === 'mismatch') {
            // A changed discrepancy is a new occurrence, even in the same billing period.
            $key .= ':' . substr(hash('sha256', sprintf('%.2F:%.2F', $alert['expected'], $alert['paid'])), 0, 16);
        }
        return $key;
    }

    public static function isValid(mixed $key): bool
    {
        return is_string($key) && strlen($key) <= 191 && (bool) preg_match('/^service-payment:(?:missing:(?:cfe|hoa|internet|water):[1-9][0-9]*:[0-9]{4}-(?:0[1-9]|1[0-2])|mismatch:(?:hoa|internet):[1-9][0-9]*:[0-9]{4}-(?:0[1-9]|1[0-2]):[a-f0-9]{16})$/D', $key);
    }
}

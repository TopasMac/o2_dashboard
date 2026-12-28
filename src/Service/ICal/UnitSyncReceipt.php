<?php

namespace App\Service\ICal;

// Like the command's last-run metrics, these are local to the running server.
final class UnitSyncReceipt
{
    public function __construct(private readonly string $directory = __DIR__.'/../../../var/metrics/ical-units') {}

    public function record(int $id, string $feed): void
    {
        if (!is_dir($this->directory) && !@mkdir($this->directory, 0750, true) && !is_dir($this->directory)) return;
        $receipt = ['feed'=>hash('sha256', $feed), 'at'=>gmdate(DATE_ATOM)];
        @file_put_contents($this->directory.'/'.$id.'.json', json_encode($receipt), LOCK_EX);
    }

    public function lastSuccess(int $id, string $feed): ?string
    {
        if (!$feed) return null;
        $receipt = json_decode((string)@file_get_contents($this->directory.'/'.$id.'.json'), true);
        return ($receipt['feed'] ?? null) === hash('sha256', $feed) ? ($receipt['at'] ?? null) : null;
    }
}

<?php

namespace App\Service;

final class CompletionDeliveryException extends \RuntimeException
{
    public function __construct(
        public readonly bool $retryable,
        public readonly int $retryAfterSeconds = 0,
    ) {
        parent::__construct('Completion delivery rejected.');
    }
}

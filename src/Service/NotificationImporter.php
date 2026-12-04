<?php

declare(strict_types=1);

namespace App\Service;

use Symfony\Component\DependencyInjection\Attribute\Autowire;

final class NotificationImporter
{
    public function __construct(private readonly NotificationStore $store,
        #[Autowire('%env(int:DASHBOARD_NOTIFICATION_ADMIN_USER_ID)%')] private readonly int $recipientId) {}

    public function import(array $input): array
    {
        [$payload, $errors] = NotificationPayload::normalize($input);
        if ($errors) return [422, ['status' => 'invalid', 'persisted' => false, 'errors' => $errors]];
        return $this->store->import($payload, $this->recipientId);
    }
}

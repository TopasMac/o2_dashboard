<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\ORM\Mapping as ORM;

/** Persistent dashboard event. Access is through recipient-scoped controllers, not API Platform. */
#[ORM\Entity]
#[ORM\Table(name: 'notification')]
#[ORM\UniqueConstraint(name: 'uniq_notification_event', columns: ['source', 'notification_type', 'external_id'])]
class Notification
{
    #[ORM\Id, ORM\GeneratedValue, ORM\Column]
    private ?int $id = null;

    #[ORM\Column(length: 32, options: ['collation' => 'utf8mb4_bin'])]
    private string $source;

    #[ORM\Column(name: 'notification_type', length: 64, options: ['collation' => 'utf8mb4_bin'])]
    private string $notificationType;

    #[ORM\Column(name: 'external_id', length: 128, options: ['collation' => 'utf8mb4_bin'])]
    private string $externalId;

    #[ORM\Column(length: 255)]
    private string $title;

    #[ORM\Column(type: 'text')]
    private string $message;

    #[ORM\Column(length: 16)]
    private string $priority;

    #[ORM\Column(name: 'action_url', length: 2048, nullable: true)]
    private ?string $actionUrl = null;

    #[ORM\Column(name: 'action_label', length: 100, nullable: true)]
    private ?string $actionLabel = null;

    #[ORM\Column(type: 'json')]
    private array $payload;

    #[ORM\Column(name: 'email_received_at', type: 'datetime_immutable')]
    private \DateTimeImmutable $emailReceivedAt;

    #[ORM\Column(name: 'received_at', type: 'datetime_immutable')]
    private \DateTimeImmutable $receivedAt;
}

<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity]
#[ORM\Table(name: 'notification_user_state')]
#[ORM\Index(name: 'idx_notification_inbox', columns: ['user_id', 'archived_at', 'notification_id'])]
#[ORM\Index(name: 'idx_notification_expiry', columns: ['archived_at', 'auto_archive_at'])]
class NotificationUserState
{
    #[ORM\Id, ORM\ManyToOne(targetEntity: Notification::class)]
    #[ORM\JoinColumn(name: 'notification_id', nullable: false, onDelete: 'RESTRICT')]
    private Notification $notification;

    #[ORM\Id, ORM\ManyToOne(targetEntity: User::class)]
    #[ORM\JoinColumn(name: 'user_id', nullable: false, onDelete: 'CASCADE')]
    private User $user;

    #[ORM\Column(name: 'read_at', type: 'datetime_immutable', nullable: true)]
    private ?\DateTimeImmutable $readAt = null;

    #[ORM\Column(name: 'archived_at', type: 'datetime_immutable', nullable: true)]
    private ?\DateTimeImmutable $archivedAt = null;

    #[ORM\Column(name: 'auto_archive_at', type: 'datetime_immutable')]
    private \DateTimeImmutable $autoArchiveAt;
}

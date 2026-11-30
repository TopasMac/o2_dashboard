<?php

namespace App\Entity;

use Doctrine\ORM\Mapping as ORM;

/** Private user state, deliberately not exposed as an API Platform resource. */
#[ORM\Entity]
#[ORM\Table(name: 'alert_user_state')]
class AlertUserState
{
    #[ORM\Id]
    #[ORM\ManyToOne(targetEntity: User::class)]
    #[ORM\JoinColumn(name: 'user_id', nullable: false, onDelete: 'CASCADE')]
    private User $user;

    #[ORM\Id]
    #[ORM\Column(name: 'occurrence_key', length: 191)]
    private string $occurrenceKey;

    #[ORM\Column(name: 'read_at', type: 'datetime_immutable', nullable: true)]
    private ?\DateTimeImmutable $readAt = null;

    #[ORM\Column(name: 'dismissed_at', type: 'datetime_immutable', nullable: true)]
    private ?\DateTimeImmutable $dismissedAt = null;
}

<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\ORM\Mapping as ORM;

/** Private storage. MyTaskStore scopes all access to the authenticated admin. */
#[ORM\Entity]
#[ORM\Table(name: 'my_task')]
#[ORM\Index(name: 'idx_my_task_owner', columns: ['assigned_to_id', 'status', 'due_date', 'id'])]
class MyTask
{
    #[ORM\Id, ORM\GeneratedValue, ORM\Column]
    private ?int $id = null;

    #[ORM\ManyToOne(targetEntity: User::class)]
    #[ORM\JoinColumn(name: 'created_by_id', nullable: false, onDelete: 'RESTRICT')]
    private User $createdBy;

    #[ORM\ManyToOne(targetEntity: User::class)]
    #[ORM\JoinColumn(name: 'assigned_to_id', nullable: false, onDelete: 'RESTRICT')]
    private User $assignedTo;

    #[ORM\Column(length: 255)]
    private string $title;

    #[ORM\Column(length: 500, nullable: true)]
    private ?string $description = null;

    #[ORM\Column(type: 'text', nullable: true)]
    private ?string $notes = null;

    #[ORM\Column(name: 'association_type', length: 16, nullable: true)]
    private ?string $associationType = null;

    #[ORM\ManyToOne(targetEntity: Unit::class)]
    #[ORM\JoinColumn(name: 'unit_id', nullable: true, onDelete: 'RESTRICT')]
    private ?Unit $unit = null;

    #[ORM\Column(name: 'due_date', type: 'date_immutable', nullable: true)]
    private ?\DateTimeImmutable $dueDate = null;

    #[ORM\Column(length: 8, options: ['default' => 'normal'])]
    private string $priority = 'normal';

    #[ORM\Column(length: 16, options: ['default' => 'pending'])]
    private string $status = 'pending';

    #[ORM\Column(name: 'repeat_rule', length: 8, nullable: true)]
    private ?string $repeatRule = null;

    #[ORM\Column(name: 'repeat_anchor', type: 'date_immutable', nullable: true)]
    private ?\DateTimeImmutable $repeatAnchor = null;

    #[ORM\Column(name: 'scheduled_date', type: 'date_immutable', nullable: true)]
    private ?\DateTimeImmutable $scheduledDate = null;

    #[ORM\OneToOne(targetEntity: self::class)]
    #[ORM\JoinColumn(name: 'previous_task_id', unique: true, nullable: true, onDelete: 'RESTRICT')]
    private ?self $previousTask = null;

    #[ORM\Column(name: 'generation_state', length: 8, nullable: true)]
    private ?string $generationState = null;

    #[ORM\Column(name: 'created_at', type: 'datetime_immutable')]
    private \DateTimeImmutable $createdAt;

    #[ORM\Column(name: 'updated_at', type: 'datetime_immutable')]
    private \DateTimeImmutable $updatedAt;

    #[ORM\Column(name: 'completed_at', type: 'datetime_immutable', nullable: true)]
    private ?\DateTimeImmutable $completedAt = null;
}

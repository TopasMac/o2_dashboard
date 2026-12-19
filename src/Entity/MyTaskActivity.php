<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity]
#[ORM\Table(name: 'my_task_activity')]
#[ORM\Index(name: 'idx_task_activity', columns: ['task_id', 'id'])]
class MyTaskActivity
{
    #[ORM\Id, ORM\GeneratedValue, ORM\Column]
    private ?int $id = null;

    #[ORM\ManyToOne(targetEntity: MyTask::class)]
    #[ORM\JoinColumn(name: 'task_id', nullable: false, onDelete: 'RESTRICT')]
    private MyTask $task;

    #[ORM\Column(length: 16)]
    private string $kind;

    #[ORM\Column(type: 'text', nullable: true)]
    private ?string $note = null;

    #[ORM\Column(type: 'json')]
    private array $changes = [];

    #[ORM\Column(name: 'recorded_at', type: 'datetime_immutable', nullable: true)]
    private ?\DateTimeImmutable $recordedAt = null;
}

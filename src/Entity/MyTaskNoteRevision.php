<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity]
#[ORM\Table(name: 'my_task_note_revision')]
#[ORM\Index(name: 'idx_task_note_revision', columns: ['activity_id', 'id'])]
class MyTaskNoteRevision
{
    #[ORM\Id, ORM\GeneratedValue, ORM\Column]
    private ?int $id = null;

    #[ORM\ManyToOne(targetEntity: MyTaskActivity::class)]
    #[ORM\JoinColumn(name: 'activity_id', nullable: false, onDelete: 'RESTRICT')]
    private MyTaskActivity $activity;

    #[ORM\Column(name: 'previous_note', type: 'text')]
    private string $previousNote;

    #[ORM\Column(name: 'changed_at', type: 'datetime_immutable')]
    private \DateTimeImmutable $changedAt;
}

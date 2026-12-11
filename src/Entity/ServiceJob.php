<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\Common\Collections\ArrayCollection;
use Doctrine\Common\Collections\Collection;
use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity]
#[ORM\Table(name: 'service_job')]
class ServiceJob
{
    public const BILL_TO_CLIENT = 'CLIENT';
    public const BILL_TO_OWNERS2 = 'OWNERS2';
    public const BILL_TO_GUEST = 'GUEST';
    public const BILL_TO_HOUSEKEEPERS = 'HOUSEKEEPERS';
    public const BILL_TO_CHOICES = [self::BILL_TO_CLIENT, self::BILL_TO_OWNERS2, self::BILL_TO_GUEST, self::BILL_TO_HOUSEKEEPERS];

    public const PENDING = 'pending';
    public const DONE = 'done';
    public const CANCELLED = 'cancelled';

    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column]
    private ?int $id = null;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false)]
    private Unit $unit;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false)]
    private TransactionCategory $category;

    #[ORM\Column(type: 'date_immutable')]
    private \DateTimeImmutable $scheduledDate;

    #[ORM\Column(length: 255)]
    private string $description;

    #[ORM\ManyToOne]
    private ?ServiceProvider $provider = null;

    #[ORM\Column(length: 16, options: ['default' => self::PENDING])]
    private string $status = self::PENDING;

    #[ORM\Column(length: 16, options: ['default' => self::BILL_TO_CLIENT])]
    private string $billTo = self::BILL_TO_CLIENT;

    #[ORM\Column(type: 'text', nullable: true)]
    private ?string $notes = null;

    #[ORM\ManyToOne(targetEntity: User::class)]
    #[ORM\JoinColumn(name: 'done_by_user_id', referencedColumnName: 'id', nullable: true, onDelete: 'RESTRICT')]
    private ?User $doneBy = null;

    #[ORM\Column(type: 'service_job_utc_datetime', nullable: true)]
    private ?\DateTimeImmutable $doneAt = null;

    #[ORM\Column(type: 'text', nullable: true)]
    private ?string $workerNotes = null;

    public function getDoneBy(): ?User { return $this->doneBy; }
    public function getDoneAt(): ?\DateTimeImmutable { return $this->doneAt; }
    public function getWorkerNotes(): ?string { return $this->workerNotes; }
    public function setWorkerNotes(?string $notes): void { $this->workerNotes = $notes; }

    public function complete(User $actor, ?\DateTimeImmutable $now = null): void
    {
        if ($this->status === self::DONE) return;
        if ($this->status === self::CANCELLED) {
            throw new \DomainException('Cancelled jobs cannot be completed.');
        }
        $this->status = self::DONE;
        $this->doneBy = $actor;
        $this->doneAt = ($now ?? new \DateTimeImmutable())->setTimezone(new \DateTimeZone('UTC'));
    }

    /** @var Collection<int, HKTransactions> */
    #[ORM\OneToMany(mappedBy: 'serviceJob', targetEntity: HKTransactions::class)]
    private Collection $allocations;

    #[ORM\OneToMany(mappedBy: 'job', targetEntity: ShuttleAllocation::class)]
    private Collection $shuttleAllocations;

    public function getShuttleAllocations(): Collection
    {
        return $this->shuttleAllocations;
    }

    public function getAllocations(): Collection
    {
        return $this->allocations;
    }

    public function __construct(
        Unit $unit,
        TransactionCategory $category,
        \DateTimeImmutable $scheduledDate,
        string $description,
        ?ServiceProvider $provider = null,
        ?string $notes = null,
    ) {
        $this->allocations = new ArrayCollection();
        $this->shuttleAllocations = new ArrayCollection();
        $this->schedule($unit, $category, $scheduledDate, $description, $provider, $notes);
    }

    public function schedule(
        Unit $unit,
        TransactionCategory $category,
        \DateTimeImmutable $scheduledDate,
        string $description,
        ?ServiceProvider $provider,
        ?string $notes,
    ): void {
        $this->unit = $unit;
        $this->category = $category;
        $this->scheduledDate = $scheduledDate;
        $this->description = $description;
        $this->provider = $provider;
        $this->notes = $notes;
    }

    public function setStatus(string $status): void
    {
        if (!in_array($status, [self::PENDING, self::DONE, self::CANCELLED], true)) {
            throw new \InvalidArgumentException('Choose a valid status.');
        }

        if ($status !== self::DONE) {
            $this->doneBy = null;
            $this->doneAt = null;
        }
        $this->status = $status;
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getUnit(): Unit
    {
        return $this->unit;
    }

    public function getCategory(): TransactionCategory
    {
        return $this->category;
    }

    public function getScheduledDate(): \DateTimeImmutable
    {
        return $this->scheduledDate;
    }

    public function getDescription(): string
    {
        return $this->description;
    }

    public function getProvider(): ?ServiceProvider
    {
        return $this->provider;
    }

    public function getStatus(): string
    {
        return $this->status;
    }

    public function getBillTo(): string
    {
        return $this->billTo;
    }

    public function setBillTo(string $billTo): void
    {
        if (!in_array($billTo, self::BILL_TO_CHOICES, true)) {
            throw new \InvalidArgumentException('Choose Client, Owners2, Guest or Housekeepers for Bill To.');
        }

        $this->billTo = $billTo;
    }

    public function getNotes(): ?string
    {
        return $this->notes;
    }
}

<?php

namespace App\Entity;

use Doctrine\ORM\Mapping as ORM;
use App\Entity\Employee;

#[ORM\Entity]
#[ORM\Table(name: 'hk_cleanings')]
#[ORM\UniqueConstraint(name: 'uniq_unit_checkout_type', columns: ['unit_id','checkout_date','cleaning_type'])]
#[ORM\HasLifecycleCallbacks]
class HKCleanings
{
    public const TYPE_CHECKOUT = 'checkout';
    public const TYPE_MIDSTAY  = 'midstay';
    public const TYPE_REFRESH  = 'refresh';
    public const TYPE_INITIAL  = 'initial';
    public const TYPE_OWNER    = 'owner';
    public const TYPE_REDO     = 'redo';

    public const BILL_TO_OWNERS2 = 'OWNERS2';
    public const BILL_TO_CLIENT  = 'CLIENT';
    public const BILL_TO_GUEST   = 'GUEST';

    public const COST_CENTRE_HK_PLAYA = 'HK_Playa';
    public const COST_CENTRE_HK_TULUM = 'HK_Tulum';
    public const COST_CENTRE_GENERAL  = 'HK_General';

    public const STATUS_SCHEDULED = 'scheduled';
    public const STATUS_DONE      = 'done';
    public const STATUS_PAID      = 'paid';
    public const STATUS_PENDING   = 'pending';
    public const STATUS_CANCELLED = 'cancelled';

    // Housekeeper report workflow (separate from cleaning workflow status)
    public const REPORT_STATUS_PENDING      = 'pending';
    public const REPORT_STATUS_REPORTED     = 'reported';
    public const REPORT_STATUS_NEEDS_REVIEW = 'needs_review';
    public const RECONCILIATION_POLICY_START = '2026-06-01';

    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: 'integer')]
    private ?int $id = null;

    // Snapshot relation to the unit (required)
    #[ORM\ManyToOne(targetEntity: Unit::class)]
    #[ORM\JoinColumn(name: 'unit_id', referencedColumnName: 'id', nullable: false, onDelete: 'RESTRICT')]
    private ?Unit $unit = null;

    // City snapshot (e.g., 'Playa', 'Tulum')
    #[ORM\Column(type: 'string', length: 64)]
    private string $city;

    // Optional linkages to a booking
    #[ORM\Column(name: 'booking_id', type: 'integer', nullable: true)]
    private ?int $bookingId = null;

    #[ORM\Column(name: 'reservation_code', type: 'string', length: 64, nullable: true)]
    private ?string $reservationCode = null;

    // Business date for the cleaning (belongs to checkout month)
    #[ORM\Column(name: 'checkout_date', type: 'date')]
    private \DateTimeInterface $checkoutDate;

    // Cleaning type
    #[ORM\Column(name: 'cleaning_type', type: 'string', length: 16)]
    private string $cleaningType = self::TYPE_CHECKOUT;

    // Allocation (who to bill for this cleaning)
    #[ORM\Column(name: 'bill_to', type: 'string', length: 16, nullable: true)]
    private ?string $billTo = null;
    public function getBillTo(): ?string
    {
        return $this->billTo;
    }

    public function setBillTo(?string $billTo): self
    {
        $this->billTo = $billTo;
        return $this;
    }

    // Internal accounting destination (where the cost/revenue is recorded)
    #[ORM\Column(name: 'cost_centre', type: 'string', length: 32, nullable: true)]
    private ?string $costCentre = null;

    public function getCostCentre(): ?string
    {
        return $this->costCentre;
    }

    public function setCostCentre(?string $costCentre): self
    {
        $this->costCentre = $costCentre;
        return $this;
    }

    // Fee actually collected by O2 (optional, may differ)
    #[ORM\Column(name: 'o2_collected_fee', type: 'decimal', precision: 10, scale: 2, nullable: true)]
    private ?string $o2CollectedFee = null;

    #[ORM\Column(type: 'decimal', precision: 12, scale: 2, nullable: true, insertable: false, updatable: false)]
    private ?string $frozenCharge = null;

    public function getFrozenCharge(): ?string
    {
        return $this->frozenCharge;
    }

    #[ORM\Column(type: 'decimal', precision: 10, scale: 2, nullable: true, insertable: false, updatable: false)]
    private ?string $frozenExpectedCost = null;

    public function getFrozenExpectedCost(): ?string
    {
        return $this->frozenExpectedCost;
    }

    public function rememberFrozenCharge(string $charge, ?string $expectedCost): void
    {
        if ($this->frozenCharge === null) {
            $this->frozenCharge = $charge;
            $this->frozenExpectedCost = $expectedCost;
        }
    }

    // Amount Owners2 pays housekeeper in Tulum per cleaning
    #[ORM\Column(name: 'cleaning_cost', type: 'decimal', precision: 10, scale: 2, nullable: true)]
    private ?string $cleaningCost = null;

    #[ORM\Column(name: 'source', type: 'string', length: 32, nullable: true)]
    private ?string $source = null;

    #[ORM\Column(name: 'laundry_cost', type: 'decimal', precision: 10, scale: 2, nullable: true)]
    private ?string $laundryCost = null;


    // Workflow status
    #[ORM\Column(type: 'string', length: 16)]
    private string $status = self::STATUS_PENDING;

    // Housekeeper report status (manual amounts entered / review state)
    #[ORM\Column(name: 'report_status', type: 'string', length: 16, nullable: true)]
    private ?string $reportStatus = null;

    public function getReportStatus(): ?string
    {
        return $this->reportStatus;
    }

    public function setReportStatus(?string $reportStatus): self
    {
        $this->reportStatus = $reportStatus;
        return $this;
    }

    // Optional worker reference by id (keep simple for now)
    #[ORM\Column(name: 'assigned_to_id', type: 'integer', nullable: true)]
    private ?int $assignedToId = null;

    #[ORM\ManyToOne(targetEntity: Employee::class)]
    #[ORM\JoinColumn(name: 'done_by_employee_id', referencedColumnName: 'id', nullable: true)]
    private ?Employee $doneByEmployee = null;

    #[ORM\ManyToOne(targetEntity: User::class)]
    #[ORM\JoinColumn(name: 'done_by_user_id', referencedColumnName: 'id', nullable: true, onDelete: 'RESTRICT')]
    private ?User $doneByUser = null;

    #[ORM\Column(name: 'completion_recorded_at', type: 'cleaning_utc_datetime', nullable: true)]
    private ?\DateTimeImmutable $completionRecordedAt = null;

    public function getDoneByUser(): ?User { return $this->doneByUser; }
    public function setDoneByUser(?User $user): self { $this->doneByUser = $user; return $this; }
    public function getCompletionRecordedAt(): ?\DateTimeImmutable { return $this->completionRecordedAt; }
    public function setCompletionRecordedAt(?\DateTimeImmutable $at): self
    {
        $this->completionRecordedAt = $at?->setTimezone(new \DateTimeZone('UTC'));
        return $this;
    }

    #[ORM\Column(name: 'done_at', type: 'datetime', nullable: true)]
    private ?\DateTimeInterface $doneAt = null;

    #[ORM\Column(name: 'assign_notes', type: 'text', nullable: true)]
    private ?string $assignNotes = null;

    #[ORM\Column(name: 'created_at', type: 'datetime_immutable')]
    private ?\DateTimeImmutable $createdAt = null;

    #[ORM\Column(name: 'updated_at', type: 'datetime_immutable')]
    private ?\DateTimeImmutable $updatedAt = null;

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getUnit(): ?Unit
    {
        return $this->unit;
    }

    public function setUnit(Unit $unit): self
    {
        $this->unit = $unit;
        return $this;
    }

    public function getCity(): string
    {
        return $this->city;
    }

    public function setCity(string $city): self
    {
        $this->city = $city;
        return $this;
    }

    public function getBookingId(): ?int
    {
        return $this->bookingId;
    }

    public function setBookingId(?int $bookingId): self
    {
        $this->bookingId = $bookingId;
        return $this;
    }

    public function getReservationCode(): ?string
    {
        return $this->reservationCode;
    }

    public function setReservationCode(?string $reservationCode): self
    {
        $this->reservationCode = $reservationCode;
        return $this;
    }

    public function getCheckoutDate(): \DateTimeInterface
    {
        return $this->checkoutDate;
    }

    public function setCheckoutDate(\DateTimeInterface $checkoutDate): self
    {
        $this->checkoutDate = $checkoutDate;
        return $this;
    }

    public function getCleaningType(): string
    {
        return $this->cleaningType;
    }

    public function setCleaningType(string $cleaningType): self
    {
        $this->cleaningType = $cleaningType;
        return $this;
    }


    public function getCleaningCost(): ?string
    {
        return $this->cleaningCost;
    }

    public function setCleaningCost(?string $cleaningCost): self
    {
        $this->cleaningCost = $cleaningCost;
        return $this;
    }

    public function getSource(): ?string
    {
        return $this->source;
    }

    public function setSource(?string $source): self
    {
        $this->source = $source;
        return $this;
    }

    public function getLaundryCost(): ?string
    {
        return $this->laundryCost;
    }

    public function setLaundryCost(?string $laundryCost): self
    {
        $this->laundryCost = $laundryCost;
        return $this;
    }

    public function getO2CollectedFee(): ?string
    {
        return $this->o2CollectedFee;
    }

    public function setO2CollectedFee(?string $o2CollectedFee): self
    {
        $this->o2CollectedFee = $o2CollectedFee;
        return $this;
    }

    public function getStatus(): string
    {
        return $this->status;
    }

    public function setStatus(string $status): self
    {
        $this->status = $status;
        return $this;
    }

    public function getAssignedToId(): ?int
    {
        return $this->assignedToId;
    }

    public function setAssignedToId(?int $assignedToId): self
    {
        $this->assignedToId = $assignedToId;
        return $this;
    }

    public function getDoneByEmployee(): ?Employee
    {
        return $this->doneByEmployee;
    }

    public function setDoneByEmployee(?Employee $employee): self
    {
        $this->doneByEmployee = $employee;
        return $this;
    }

    public function getDoneAt(): ?\DateTimeInterface
    {
        return $this->doneAt;
    }

    public function setDoneAt(?\DateTimeInterface $doneAt): self
    {
        $this->doneAt = $doneAt;
        return $this;
    }

    public function getAssignNotes(): ?string
    {
        return $this->assignNotes;
    }

    public function setAssignNotes(?string $assignNotes): self
    {
        $this->assignNotes = $assignNotes;
        return $this;
    }

    public function getCreatedAt(): ?\DateTimeImmutable
    {
        return $this->createdAt;
    }

    public function getUpdatedAt(): ?\DateTimeImmutable
    {
        return $this->updatedAt;
    }

    #[ORM\PrePersist]
    public function onPrePersist(): void
    {
        $now = new \DateTimeImmutable('now');
        $this->createdAt = $this->createdAt ?? $now;
        $this->updatedAt = $this->updatedAt ?? $now;
        // sensible defaults
        if (!$this->cleaningType) {
            $this->cleaningType = self::TYPE_CHECKOUT;
        }
        if (!$this->status) {
            $this->status = self::STATUS_PENDING;
        }
        // bill_to = who is billed for this cleaning (payer), not which division supports the cost.
        // Defaults:
        // - checkout: fee is collected by Owners2 (guest pays Owners2) => billed to OWNERS2
        // - owner: owner pays Owners2 and Owners2 pays HK => billed to CLIENT
        // - redo: not charged to anyone (no revenue) but still belongs to HK workflow; leave billTo as null.
        if ($this->billTo === null) {
            if ($this->cleaningType === self::TYPE_CHECKOUT) {
                $this->billTo = self::BILL_TO_OWNERS2;
            } elseif ($this->cleaningType === self::TYPE_OWNER) {
                $this->billTo = self::BILL_TO_CLIENT;
            }
        }

        // Default cost_centre based on city (can be overridden later)
        if ($this->costCentre === null) {
            $city = strtolower(trim((string)($this->city ?? '')));
            if ($city === strtolower('Playa del Carmen')) {
                $this->costCentre = self::COST_CENTRE_HK_PLAYA;
            } elseif ($city === strtolower('Tulum')) {
                $this->costCentre = self::COST_CENTRE_HK_TULUM;
            } else {
                $this->costCentre = self::COST_CENTRE_GENERAL;
            }
        }

        // Legacy default before 2026-06-01:
        // - Playa del Carmen DONE rows were assumed reported.
        // New policy from the cutoff onward: every reconciliation starts pending.
        if ($this->reportStatus === null) {
            $city = strtolower(trim((string)($this->city ?? '')));
            $usesLegacyReporting = !isset($this->checkoutDate)
                || $this->checkoutDate->format('Y-m-d') < self::RECONCILIATION_POLICY_START;
            if ($usesLegacyReporting
                && $city === strtolower('Playa del Carmen')
                && $this->status === self::STATUS_DONE
            ) {
                $this->reportStatus = self::REPORT_STATUS_REPORTED;
            } else {
                $this->reportStatus = self::REPORT_STATUS_PENDING;
            }
        }
    }

    #[ORM\PreUpdate]
    public function onPreUpdate(): void
    {
        $this->updatedAt = new \DateTimeImmutable('now');

        // Preserve the legacy Playa auto-report behavior only before the policy cutoff.
        $usesLegacyReporting = !isset($this->checkoutDate)
            || $this->checkoutDate->format('Y-m-d') < self::RECONCILIATION_POLICY_START;
        if ($usesLegacyReporting
            && ($this->reportStatus === null || $this->reportStatus === self::REPORT_STATUS_PENDING)
        ) {
            $city = strtolower(trim((string)($this->city ?? '')));
            if ($city === strtolower('Playa del Carmen') && $this->status === self::STATUS_DONE) {
                $this->reportStatus = self::REPORT_STATUS_REPORTED;
            }
        }
    }
}

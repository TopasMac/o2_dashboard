<?php

declare(strict_types=1);

namespace App\Entity;

use App\Service\ServiceJobBilling;
use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity]
#[ORM\UniqueConstraint(name: 'uniq_shuttle_request', columns: ['job_id', 'request_key'])]
class ShuttleAllocation
{
    #[ORM\Id, ORM\GeneratedValue, ORM\Column]
    private ?int $id = null;

    #[ORM\OneToOne(targetEntity: O2Transactions::class, inversedBy: 'shuttleAllocation', cascade: ['persist', 'remove'], orphanRemoval: true)]
    private ?O2Transactions $posting = null;

    #[ORM\ManyToOne(targetEntity: UnitDocument::class, cascade: ['remove'])]
    private ?UnitDocument $firstDocument = null;

    #[ORM\ManyToOne(targetEntity: UnitDocument::class, cascade: ['remove'])]
    private ?UnitDocument $secondDocument = null;

    #[ORM\Column(type: 'date_immutable')]
    private \DateTimeImmutable $date;

    #[ORM\Column(length: 32)]
    private string $target;

    #[ORM\Column(length: 32)]
    private string $costCentre;

    #[ORM\Column(length: 255)]
    private string $description;

    #[ORM\Column(type: 'text', nullable: true)]
    private ?string $notes;

    #[ORM\Column(type: 'decimal', precision: 10, scale: 2)]
    private string $paid;

    #[ORM\Column(type: 'decimal', precision: 10, scale: 2)]
    private string $charged;

    public function __construct(
        #[ORM\ManyToOne(inversedBy: 'shuttleAllocations'), ORM\JoinColumn(nullable: false)]
        private ServiceJob $job,
        #[ORM\Column(length: 36)]
        private string $requestKey,
    ) {}

    public function revise(\DateTimeImmutable $date, string $target, string $description, ?string $notes, string $paid, string $charged): void
    {
        $this->date = $date;
        $this->target = $target;
        $this->description = $description;
        $this->notes = $notes;
        $this->paid = $paid;
        $this->charged = $charged;
        $this->costCentre = ServiceJobBilling::costCentre($this->job->getUnit()->getCity(), HKTransactions::ALLOC_OWNERS2);
        $net = self::cents($charged) - self::cents($paid);
        if ($net === 0) {
            $this->posting = null;
            return;
        }
        if (!$this->posting) {
            $this->posting = (new O2Transactions())->setTransactionCode(O2Transactions::newCode(10));
        }
        $amount = abs($net);
        $this->posting->setCostCentre($this->costCentre)->setDate(\DateTime::createFromImmutable($date))
            ->setCategory($this->job->getCategory())->setDescription($description)->setComments($notes)
            ->setType($net > 0 ? 'Ingreso' : 'Gasto')->setAmount(sprintf('%d.%02d', intdiv($amount, 100), $amount % 100));
    }

    private static function cents(string $value): int
    {
        [$whole, $fraction] = array_pad(explode('.', $value), 2, '');
        return (int) $whole * 100 + (int) str_pad($fraction, 2, '0');
    }

    public function posting(): ?O2Transactions { return $this->posting; }

    public function attach(UnitDocument $document): void
    {
        if (!$this->firstDocument) {
            $this->firstDocument = $document;
        } elseif (!$this->secondDocument) {
            $this->secondDocument = $document;
        } else {
            throw new \LogicException('Both attachment slots are full.');
        }
    }

    public function row(): array
    {
        $documents = array_values(array_filter([$this->firstDocument, $this->secondDocument]));
        return [
            'id' => 'shuttle-'.$this->id, 'lineType' => 'shuttle',
            'transactionCode' => $this->posting?->getTransactionCode(),
            'attachmentCount' => count($documents),
            'documents' => array_map(static fn (UnitDocument $doc) => [
                'name' => $doc->getFilename(), 'url' => $doc->getPublicUrl(),
            ], $documents),
            'date' => $this->date->format('Y-m-d'), 'categoryId' => $this->job->getCategory()->getId(),
            'allocationTarget' => $this->target, 'costCentre' => $this->costCentre,
            'description' => $this->description, 'notes' => $this->notes, 'paid' => $this->paid, 'charged' => $this->charged,
        ];
    }
}

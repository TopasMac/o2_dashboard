<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Validator\Constraints as Assert;

#[ORM\Entity]
#[ORM\Table(name: 'reviews_airbnb_rating')]
#[ORM\UniqueConstraint(name: 'UNIQ_REVIEW_RATING_AIRBNB', columns: ['airbnb_review_id'])]
#[ORM\Index(name: 'IDX_REVIEW_RATING_UNIT', columns: ['unit_id'])]
class ReviewsAirbnbRating
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: 'integer')]
    private ?int $id = null;

    // External identifiers must stay strings, including in JSON responses.
    #[ORM\Column(name: 'airbnb_review_id', type: 'string', length: 64)]
    #[Assert\NotBlank]
    #[Assert\Length(max: 64)]
    #[Assert\Regex(pattern: '/^[0-9]+$/D')]
    private ?string $airbnbReviewId = null;

    // Preserve the name received from the import independently of future unit renames.
    #[ORM\Column(name: 'unit_name', type: 'string', length: 255)]
    #[Assert\NotBlank]
    #[Assert\Length(max: 255)]
    private ?string $unitName = null;

    #[ORM\ManyToOne(targetEntity: Unit::class)]
    #[ORM\JoinColumn(name: 'unit_id', referencedColumnName: 'id', nullable: true, onDelete: 'RESTRICT')]
    private ?Unit $unit = null;

    #[ORM\Column(name: 'guest_name', type: 'string', length: 255, nullable: true)]
    #[Assert\NotBlank(allowNull: true, normalizer: 'trim')]
    #[Assert\Length(max: 255)]
    private ?string $guestName = null;

    #[ORM\Column(name: 'check_in', type: 'date_immutable', nullable: true)]
    private ?\DateTimeImmutable $checkIn = null;

    #[ORM\Column(name: 'check_out', type: 'date_immutable', nullable: true)]
    #[Assert\GreaterThan(propertyPath: 'checkIn', message: 'Check-out must be after check-in.')]
    private ?\DateTimeImmutable $checkOut = null;

    #[ORM\Column(type: 'smallint')]
    #[Assert\NotNull]
    #[Assert\Range(min: 1, max: 5)]
    private ?int $rating = null;

    // Review publication date supplied by the flow, without a time or timezone.
    #[ORM\Column(type: 'date_immutable')]
    #[Assert\NotNull]
    private ?\DateTimeImmutable $date = null;

    #[ORM\Column(type: 'string', length: 2048)]
    #[Assert\NotBlank]
    #[Assert\Length(max: 2048)]
    #[Assert\Url(protocols: ['https'], requireTld: false)]
    private ?string $url = null;

    public function getId(): ?int { return $this->id; }
    public function getAirbnbReviewId(): ?string { return $this->airbnbReviewId; }
    public function setAirbnbReviewId(string $id): self { $this->airbnbReviewId = $id; return $this; }
    public function getUnitName(): ?string { return $this->unitName; }
    public function setUnitName(string $name): self { $this->unitName = $name; return $this; }
    public function getUnit(): ?Unit { return $this->unit; }
    public function setUnit(?Unit $unit): self { $this->unit = $unit; return $this; }
    public function getGuestName(): ?string { return $this->guestName; }
    public function setGuestName(?string $name): self { $this->guestName = $name; return $this; }
    public function getCheckIn(): ?\DateTimeImmutable { return $this->checkIn; }
    public function setCheckIn(\DateTimeImmutable $date): self { $this->checkIn = $date->setTime(0, 0); return $this; }
    public function getCheckOut(): ?\DateTimeImmutable { return $this->checkOut; }
    public function setCheckOut(\DateTimeImmutable $date): self { $this->checkOut = $date->setTime(0, 0); return $this; }
    public function getRating(): ?int { return $this->rating; }
    public function setRating(int $rating): self { $this->rating = $rating; return $this; }
    public function getDate(): ?\DateTimeImmutable { return $this->date; }
    public function setDate(\DateTimeImmutable $date): self { $this->date = $date->setTime(0, 0); return $this; }
    public function getUrl(): ?string { return $this->url; }
    public function setUrl(string $url): self { $this->url = $url; return $this; }
}

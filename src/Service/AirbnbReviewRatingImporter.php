<?php

declare(strict_types=1);

namespace App\Service;

use App\Entity\ReviewsAirbnbRating;
use App\Entity\Unit;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Validator\Validator\ValidatorInterface;

class AirbnbReviewRatingImporter
{
    public function __construct(private EntityManagerInterface $em, private ValidatorInterface $validator) {}

    /** @return array{int, array<string, mixed>} */
    public function import(array $data): array
    {
        $errors = [];
        $dryRun = $data['dryRun'] ?? false;
        if (array_key_exists('dryRun', $data) && !is_bool($data['dryRun'])) {
            $errors['dryRun'] = 'Must be a JSON boolean.';
        }
        foreach (['airbnb_review_id', 'unit_name', 'link', 'date', 'check_in', 'check_out'] as $field) {
            if (!isset($data[$field]) || !is_string($data[$field]) || trim($data[$field]) === '') {
                $errors[$field] = 'A non-empty string is required.';
            }
        }
        $guest = $data['guest_name'] ?? null;
        if ($guest !== null && !is_string($guest)) {
            $errors['guest_name'] = 'A string or null is required.';
        } elseif ($guest !== null) {
            $guest = trim($guest);
        }
        if (!isset($data['rating']) || !is_int($data['rating'])) {
            $errors['rating'] = 'An integer from 1 to 5 is required.';
        }
        $dates = [];
        foreach (['date', 'check_in', 'check_out'] as $field) {
            if (isset($errors[$field])) continue;
            try {
                $date = \DateTimeImmutable::createFromFormat('!Y-m-d', $data[$field]);
            } catch (\ValueError) {
                $date = false;
            }
            if (!$date || $date->format('Y-m-d') !== $data[$field]) {
                $errors[$field] = 'A valid date in YYYY-MM-DD format is required.';
            } else {
                $dates[$field] = $date;
            }
        }
        if ($errors) return $this->invalid($errors);

        $candidate = (new ReviewsAirbnbRating())
            ->setAirbnbReviewId(trim($data['airbnb_review_id']))
            ->setUnitName(trim($data['unit_name']))
            ->setGuestName($guest === '' ? null : $guest)
            ->setRating($data['rating'])
            ->setDate($dates['date'])
            ->setCheckIn($dates['check_in'])
            ->setCheckOut($dates['check_out'])
            ->setUrl(trim($data['link']));
        foreach ($this->validator->validate($candidate) as $violation) {
            $errors[$violation->getPropertyPath()] = $violation->getMessage();
        }
        if ($errors) return $this->invalid($errors);

        $repository = $this->em->getRepository(ReviewsAirbnbRating::class);
        $existing = $repository->findOneBy(['airbnbReviewId' => $candidate->getAirbnbReviewId()]);
        if ($existing !== null) {
            // Compare submitted values only: unit relationships may be resolved later.
            $same = $this->payload($existing) === $this->payload($candidate);
            return [$same ? 200 : 409, [
                'status' => $same ? 'duplicate' : 'conflict',
                'dryRun' => $dryRun, 'persisted' => false, 'id' => $existing->getId(),
                'message' => $same ? 'Review already imported.' : 'This Airbnb review ID already has different data; no changes saved.',
            ]];
        }

        $unit = $this->em->getRepository(Unit::class)->findOneBy([
            'unitName' => AirbnbReviewUnitName::forLookup($candidate->getUnitName()),
        ]);
        $candidate->setUnit($unit);
        $body = [
            'status' => $dryRun ? 'preview' : 'created',
            'dryRun' => $dryRun, 'persisted' => false,
            'unit_id' => $unit?->getId(),
            'warnings' => $unit === null ? ['Unit name not found; unit_id is empty.'] : [],
            'review' => $this->payload($candidate),
        ];
        if ($dryRun) return [200, $body];

        try {
            $this->em->persist($candidate);
            $this->em->flush();
        } catch (UniqueConstraintViolationException) {
            // The unique index also protects simultaneous requests. A retry will resolve the duplicate.
            return [409, ['status' => 'conflict', 'persisted' => false, 'dryRun' => false,
                'message' => 'Review imported concurrently; retry the same payload to check the existing record.']];
        }
        $body['persisted'] = true;
        $body['id'] = $candidate->getId();
        return [201, $body];
    }

    private function invalid(array $errors): array
    {
        return [422, ['status' => 'invalid', 'persisted' => false, 'errors' => $errors]];
    }

    private function payload(ReviewsAirbnbRating $review): array
    {
        return [
            'airbnb_review_id' => $review->getAirbnbReviewId(),
            'rating' => $review->getRating(), 'unit_name' => $review->getUnitName(),
            'guest_name' => $review->getGuestName(), 'link' => $review->getUrl(),
            'date' => $review->getDate()?->format('Y-m-d'),
            'check_in' => $review->getCheckIn()?->format('Y-m-d'),
            'check_out' => $review->getCheckOut()?->format('Y-m-d'),
        ];
    }
}

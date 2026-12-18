<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Entity\ReviewsAirbnbRating;
use App\Entity\Unit;
use App\Service\AirbnbReviewRatingImporter;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\EntityRepository;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Validator\Validation;

final class AirbnbReviewRatingImporterTest extends TestCase
{
    public static function payload(): array
    {
        return ['airbnb_review_id' => '1605931977857118089', 'rating' => 2,
            'unit_name' => 'Synthetic_Rating_Unit', 'guest_name' => 'Synthetic Guest',
            'link' => 'https://www.airbnb.com/progress/reviews/details/1605931977857118089',
            'date' => '2026-11-29', 'check_in' => '2026-01-21', 'check_out' => '2026-01-24'];
    }

    private function importer(EntityManagerInterface $em): AirbnbReviewRatingImporter
    {
        return new AirbnbReviewRatingImporter($em, Validation::createValidatorBuilder()->enableAttributeMapping()->getValidator());
    }

    private function repositories(EntityManagerInterface $em, ?Unit $unit = null, ?ReviewsAirbnbRating $existing = null, string $unitName = 'Synthetic_Rating_Unit'): void
    {
        $ratings = $this->createMock(EntityRepository::class);
        $ratings->expects(self::once())->method('findOneBy')->with(['airbnbReviewId' => '1605931977857118089'])->willReturn($existing);
        $units = $this->createMock(EntityRepository::class);
        if ($existing === null) {
            $units->expects(self::once())->method('findOneBy')->with(['unitName' => $unitName])->willReturn($unit);
        } else {
            $units->expects(self::never())->method('findOneBy');
        }
        $em->method('getRepository')->willReturnMap([[ReviewsAirbnbRating::class, $ratings], [Unit::class, $units]]);
    }

    public function testDryRunHasNoWritesForMatchedAndUnknownUnits(): void
    {
        foreach ([null, new Unit()] as $unit) {
            if ($unit) (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, 7);
            $em = $this->createMock(EntityManagerInterface::class);
            $this->repositories($em, $unit);
            $em->expects(self::never())->method('persist');
            $em->expects(self::never())->method('flush');
            [$status, $body] = $this->importer($em)->import(self::payload() + ['dryRun' => true]);
            self::assertSame(200, $status);
            self::assertFalse($body['persisted']);
            self::assertSame($unit ? 7 : null, $body['unit_id']);
            self::assertCount($unit ? 0 : 1, $body['warnings']);
        }
    }

    public function testCreationPersistsOnlyTheRatingIncludingForUnknownUnits(): void
    {
        foreach ([null, new Unit()] as $unit) {
            if ($unit) (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, 7);
            $em = $this->createMock(EntityManagerInterface::class);
            $this->repositories($em, $unit);
            $em->expects(self::once())->method('persist')->with(self::callback(function ($entity) use ($unit) {
                self::assertInstanceOf(ReviewsAirbnbRating::class, $entity);
                self::assertSame($unit, $entity->getUnit());
                self::assertSame('Synthetic_Rating_Unit', $entity->getUnitName());
                self::assertSame('Synthetic Guest', $entity->getGuestName());
                return true;
            }));
            $em->expects(self::once())->method('flush');
            [$status, $body] = $this->importer($em)->import(self::payload());
            self::assertSame(201, $status);
            self::assertTrue($body['persisted']);
        }
    }

    public function testDirectImportResolvesConfirmedUnitNameAndPreservesSubmittedName(): void
    {
        $em = $this->createMock(EntityManagerInterface::class);
        $unit = new Unit();
        (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, 777);
        $this->repositories($em, $unit, unitName: 'Amira_A211C');
        [$code, $body] = $this->importer($em)->import(array_replace(self::payload(), [
            'unit_name' => 'Amira_C211A', 'dryRun' => true,
        ]));
        self::assertSame(200, $code);
        self::assertSame([], $body['warnings']);
        self::assertSame('Amira_C211A', $body['review']['unit_name']);
    }

    public function testAnonymousReviewPreview(): void
    {
        foreach ([[], ['guest_name' => null], ['guest_name' => ''], ['guest_name' => '  ']] as $fields) {
            $payload = self::payload();
            unset($payload['guest_name']);
            $em = $this->createMock(EntityManagerInterface::class);
            $this->repositories($em);
            [$code, $result] = $this->importer($em)->import($payload + $fields + ['dryRun' => true]);
            self::assertSame(200, $code);
            self::assertNull($result['review']['guest_name']);
        }
    }

    public function testInvalidPayloadsNeverQueryOrWrite(): void
    {
        $cases = [[], ['rating' => '2'], ['rating' => 6], ['rating' => 2.5], ['airbnb_review_id' => 1605931977857118089],
            ['airbnb_review_id' => 'abc'], ['date' => '2026-02-30'], ['check_in' => "2026-01-21\0"],
            ['check_out' => '2026-01-21'], ['check_out' => '2026-01-20'], ['date' => '2026-1-1'],
            ['guest_name' => []], ['guest_name' => 42], ['guest_name' => str_repeat('x', 256)], ['link' => 'javascript:alert(1)'], ['link' => []],
            ['dryRun' => 'true'], ['dryRun' => null], ['dryRun' => 1]];
        foreach ($cases as $i => $overrides) {
            $em = $this->createMock(EntityManagerInterface::class);
            $em->expects(self::never())->method('getRepository');
            $em->expects(self::never())->method('persist');
            $em->expects(self::never())->method('flush');
            [$status, $body] = $this->importer($em)->import($i === 0 ? [] : array_replace(self::payload(), $overrides));
            self::assertSame(422, $status, 'Case '.$i);
            self::assertFalse($body['persisted']);
        }
    }

    public function testIdenticalRetryAndConflictingRetryNeverWrite(): void
    {
        $existing = (new ReviewsAirbnbRating())->setAirbnbReviewId('1605931977857118089')
            ->setUnitName('Synthetic_Rating_Unit')->setGuestName('Synthetic Guest')->setRating(2)
            ->setUrl(self::payload()['link'])->setDate(new \DateTimeImmutable('2026-11-29'))
            ->setCheckIn(new \DateTimeImmutable('2026-01-21'))->setCheckOut(new \DateTimeImmutable('2026-01-24'));
        foreach ([false, true] as $dryRun) {
            foreach ([2, 3] as $rating) {
                $em = $this->createMock(EntityManagerInterface::class);
                $this->repositories($em, existing: $existing);
                $em->expects(self::never())->method('persist');
                $em->expects(self::never())->method('flush');
                [$status, $body] = $this->importer($em)->import(array_replace(self::payload(), ['rating' => $rating, 'dryRun' => $dryRun]));
                self::assertSame($rating === 2 ? 200 : 409, $status);
                self::assertFalse($body['persisted']);
                self::assertSame(2, $existing->getRating());
            }
        }
    }
    public function testConcurrentDuplicateReturnsConflictWithoutAnotherWrite(): void
    {
        $em = $this->createMock(EntityManagerInterface::class);
        $this->repositories($em);
        $em->expects(self::once())->method('persist');
        $driverError = new \Doctrine\DBAL\Driver\PDO\Exception('Synthetic duplicate', '23000', 1062);
        $em->expects(self::once())->method('flush')->willThrowException(
            new \Doctrine\DBAL\Exception\UniqueConstraintViolationException($driverError, null)
        );
        [$status, $body] = $this->importer($em)->import(self::payload());
        self::assertSame(409, $status);
        self::assertFalse($body['persisted']);
    }

}

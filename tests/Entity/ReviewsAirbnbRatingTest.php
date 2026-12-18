<?php

declare(strict_types=1);

namespace App\Tests\Entity;

use App\Entity\ReviewsAirbnbRating;
use App\Entity\Unit;
use Doctrine\ORM\Mapping\ClassMetadata;
use Doctrine\ORM\Mapping\Driver\AttributeDriver;
use Doctrine\ORM\Mapping\UnderscoreNamingStrategy;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Validator\Validation;

final class ReviewsAirbnbRatingTest extends TestCase
{
    private function validReview(): ReviewsAirbnbRating
    {
        return (new ReviewsAirbnbRating())
            ->setAirbnbReviewId('1812430091283199701')
            ->setUnitName('Synthetic_203')
            ->setUnit((new Unit())->setUnitName('Synthetic_203'))
            ->setGuestName('Synthetic Guest')
            ->setCheckIn(new \DateTimeImmutable('2026-01-21 15:00:00'))
            ->setCheckOut(new \DateTimeImmutable('2026-01-24 11:00:00'))
            ->setRating(4)
            ->setDate(new \DateTimeImmutable('2026-11-29 16:45:00'))
            ->setUrl('https://www.airbnb.com/progress/reviews/details/1812430091283199701');
    }

    public function testPublicationDateAndLargeExternalIdentifierArePreserved(): void
    {
        $review = $this->validReview();
        self::assertSame('1812430091283199701', $review->getAirbnbReviewId());
        self::assertSame('2026-11-29 00:00:00', $review->getDate()->format('Y-m-d H:i:s'));
        self::assertCount(0, Validation::createValidatorBuilder()->enableAttributeMapping()->getValidator()->validate($review));
    }

    public function testGuestAndStayDatesArePreserved(): void
    {
        $review = $this->validReview();
        self::assertSame('Synthetic Guest', $review->getGuestName());
        self::assertSame('2026-01-21 00:00:00', $review->getCheckIn()->format('Y-m-d H:i:s'));
        self::assertSame('2026-01-24 00:00:00', $review->getCheckOut()->format('Y-m-d H:i:s'));
        $validator = Validation::createValidatorBuilder()->enableAttributeMapping()->getValidator();
        foreach (['2026-01-21', '2026-01-20'] as $checkout) {
            $violations = $validator->validate($review->setCheckOut(new \DateTimeImmutable($checkout)));
            self::assertCount(1, $violations);
            self::assertSame('checkOut', $violations[0]->getPropertyPath());
        }
        self::assertCount(1, $validator->validate($this->validReview()->setGuestName(' ')));
    }

    public function testInvalidRatingsAreRejected(): void
    {
        $validator = Validation::createValidatorBuilder()->enableAttributeMapping()->getValidator();
        foreach ([0, 6] as $rating) {
            $violations = $validator->validate($this->validReview()->setRating($rating));
            self::assertCount(1, $violations);
            self::assertSame('rating', $violations[0]->getPropertyPath());
        }
    }

    public function testRequiredFieldsCannotBeOmitted(): void
    {
        $violations = Validation::createValidatorBuilder()->enableAttributeMapping()->getValidator()->validate(new ReviewsAirbnbRating());
        $fields = [];
        foreach ($violations as $violation) {
            $fields[] = $violation->getPropertyPath();
        }
        sort($fields);
        self::assertSame(['airbnbReviewId', 'date', 'rating', 'unitName', 'url'], $fields);
    }

    public function testMappingPreservesRatingsWhenUnitsAreDeleted(): void
    {
        $metadata = new ClassMetadata(ReviewsAirbnbRating::class, new UnderscoreNamingStrategy(CASE_LOWER, true));
        $metadata->initializeReflection(new \Doctrine\Persistence\Mapping\RuntimeReflectionService());
        (new AttributeDriver([__DIR__ . '/../../src/Entity']))->loadMetadataForClass(ReviewsAirbnbRating::class, $metadata);
        self::assertSame('reviews_airbnb_rating', $metadata->getTableName());
        self::assertSame('string', $metadata->getTypeOfField('airbnbReviewId'));
        self::assertSame('date_immutable', $metadata->getTypeOfField('date'));
        foreach (['checkIn' => 'check_in', 'checkOut' => 'check_out'] as $field => $column) {
            self::assertSame('date_immutable', $metadata->getTypeOfField($field));
            self::assertSame($column, $metadata->getColumnName($field));
            self::assertTrue($metadata->isNullable($field));
        }
        self::assertTrue($metadata->isNullable('guestName'));
        self::assertSame('guest_name', $metadata->getColumnName('guestName'));
        self::assertSame(['airbnb_review_id'], $metadata->table['uniqueConstraints']['UNIQ_REVIEW_RATING_AIRBNB']['columns']);
        $unit = $metadata->getAssociationMapping('unit');
        self::assertSame(Unit::class, $unit->targetEntity);
        self::assertTrue($unit->joinColumns[0]->nullable);
        self::assertSame('RESTRICT', $unit->joinColumns[0]->onDelete);
        self::assertFalse($unit->isCascadeRemove());
    }
    public function testMigrationOnlyCreatesTheNewTableAndRollbackDropsIt(): void
    {
        require_once __DIR__ . '/../../migrations/Version20261129000000.php';
        // Explicit version permits SQL inspection without opening a database connection.
        $connection = \Doctrine\DBAL\DriverManager::getConnection([
            'driver' => 'pdo_mysql', 'serverVersion' => '8.0.43',
        ]);
        $migration = new \DoctrineMigrations\Version20261129000000($connection, new \Psr\Log\NullLogger());
        $migration->up(new \Doctrine\DBAL\Schema\Schema());
        self::assertCount(1, $migration->getSql());
        $sql = $migration->getSql()[0]->getStatement();
        self::assertStringStartsWith('CREATE TABLE reviews_airbnb_rating', $sql);
        self::assertStringContainsString('UNIQUE INDEX UNIQ_REVIEW_RATING_AIRBNB (airbnb_review_id)', $sql);
        self::assertStringContainsString('REFERENCES unit (id) ON DELETE RESTRICT', $sql);
        self::assertStringContainsString('CHECK (rating BETWEEN 1 AND 5)', $sql);
        self::assertStringContainsString('guest_name VARCHAR(255) NOT NULL', $sql);
        self::assertStringContainsString("check_in DATE NOT NULL COMMENT '(DC2Type:date_immutable)'", $sql);
        self::assertStringContainsString("check_out DATE NOT NULL COMMENT '(DC2Type:date_immutable)'", $sql);
        self::assertStringContainsString('CHECK (check_out > check_in)', $sql);
        self::assertFalse($connection->isConnected());

        $rollback = new \DoctrineMigrations\Version20261129000000($connection, new \Psr\Log\NullLogger());
        $rollback->down(new \Doctrine\DBAL\Schema\Schema());
        self::assertCount(1, $rollback->getSql());
        self::assertSame('DROP TABLE reviews_airbnb_rating', $rollback->getSql()[0]->getStatement());
    }

    public function testOptionalUnitMigrationRefusesUnsafeRollback(): void
    {
        require_once __DIR__ . '/../../migrations/Version20261129000100.php';
        $connection = $this->createMock(\Doctrine\DBAL\Connection::class);
        $connection->method('createSchemaManager')->willReturn($this->createMock(\Doctrine\DBAL\Schema\AbstractSchemaManager::class));
        $connection->method('getDatabasePlatform')->willReturn(new \Doctrine\DBAL\Platforms\MySQL80Platform());
        $connection->expects(self::once())->method('fetchOne')->willReturn(1);
        $migration = new \DoctrineMigrations\Version20261129000100($connection, new \Psr\Log\NullLogger());
        $migration->up(new \Doctrine\DBAL\Schema\Schema());
        self::assertSame('ALTER TABLE reviews_airbnb_rating MODIFY unit_id INT DEFAULT NULL', $migration->getSql()[0]->getStatement());
        $this->expectException(\Doctrine\Migrations\Exception\AbortMigration::class);
        $migration->down(new \Doctrine\DBAL\Schema\Schema());
    }

}

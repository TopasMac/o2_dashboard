<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261129000000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Create Airbnb received ratings with unique external review IDs and required unit references';
    }

    public function up(Schema $schema): void
    {
        $this->addSql("CREATE TABLE reviews_airbnb_rating (
            id INT AUTO_INCREMENT NOT NULL,
            unit_id INT NOT NULL,
            airbnb_review_id VARCHAR(64) NOT NULL,
            unit_name VARCHAR(255) NOT NULL,
            guest_name VARCHAR(255) NOT NULL,
            check_in DATE NOT NULL COMMENT '(DC2Type:date_immutable)',
            check_out DATE NOT NULL COMMENT '(DC2Type:date_immutable)',
            rating SMALLINT NOT NULL,
            date DATE NOT NULL COMMENT '(DC2Type:date_immutable)',
            url VARCHAR(2048) NOT NULL,
            UNIQUE INDEX UNIQ_REVIEW_RATING_AIRBNB (airbnb_review_id),
            INDEX IDX_REVIEW_RATING_UNIT (unit_id),
            CONSTRAINT FK_REVIEW_RATING_UNIT FOREIGN KEY (unit_id) REFERENCES unit (id) ON DELETE RESTRICT,
            CONSTRAINT CHK_REVIEW_RATING_RANGE CHECK (rating BETWEEN 1 AND 5),
            CONSTRAINT CHK_REVIEW_RATING_STAY CHECK (check_out > check_in),
            PRIMARY KEY (id)
        ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE = InnoDB");
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE reviews_airbnb_rating');
    }
}

<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261218000300 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Accept Airbnb ratings when the review email omits the guest name';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE reviews_airbnb_rating MODIFY guest_name VARCHAR(255) DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((bool) $this->connection->fetchOne(
            'SELECT EXISTS(SELECT 1 FROM reviews_airbnb_rating WHERE guest_name IS NULL)'
        ), 'Cannot require guest names while anonymous reviews exist.');
        $this->addSql('ALTER TABLE reviews_airbnb_rating MODIFY guest_name VARCHAR(255) NOT NULL');
    }
}

<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261129000100 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Allow Airbnb ratings with an unmatched unit name to retain a null unit reference';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE reviews_airbnb_rating MODIFY unit_id INT DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((bool) $this->connection->fetchOne('SELECT EXISTS(SELECT 1 FROM reviews_airbnb_rating WHERE unit_id IS NULL)'), 'Resolve unmatched unit references before restoring the required relationship.');
        $this->addSql('ALTER TABLE reviews_airbnb_rating MODIFY unit_id INT NOT NULL');
    }
}

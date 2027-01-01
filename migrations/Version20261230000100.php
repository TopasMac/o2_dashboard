<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261230000100 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Share Airbnb listing guide checkmarks across administrators for each unit.';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE unit_listing_guide (
            unit_id INT NOT NULL PRIMARY KEY,
            checks_json JSON NOT NULL,
            CONSTRAINT fk_listing_guide_unit FOREIGN KEY (unit_id) REFERENCES unit(id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((bool) $this->connection->fetchOne('SELECT 1 FROM unit_listing_guide LIMIT 1'),
            'Preserve saved listing progress before rollback.');
        $this->addSql('DROP TABLE unit_listing_guide');
    }
}

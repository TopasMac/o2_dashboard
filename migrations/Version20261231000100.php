<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261231000100 extends AbstractMigration
{
    public function getDescription(): string { return 'Persist admin listing content and cover overlays with revision checks.'; }
    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE airbnb_listing_draft (
            scope_key VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
            revision INT UNSIGNED NOT NULL,
            payload JSON NOT NULL
        ) ENGINE=InnoDB');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((bool) $this->connection->fetchOne('SELECT 1 FROM airbnb_listing_draft LIMIT 1'),
            'Preserve saved listing drafts before rollback.');
        $this->addSql('DROP TABLE airbnb_listing_draft');
    }
}

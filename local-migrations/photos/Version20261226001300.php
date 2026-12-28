<?php

namespace LocalPhotos;

use Doctrine\DBAL\Platforms\SqlitePlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261226001300 extends AbstractMigration
{
    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof SqlitePlatform);
        $this->addSql('CREATE TABLE IF NOT EXISTS condo_amenities (
            condo_id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, settings TEXT NOT NULL)');
        $this->addSql('PRAGMA user_version = 13');
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException();
    }
}

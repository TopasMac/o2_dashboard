<?php

namespace LocalPhotos;

use Doctrine\DBAL\Platforms\SqlitePlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261226001200 extends AbstractMigration
{
    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof SqlitePlatform);
        $this->addSql('CREATE TABLE IF NOT EXISTS area_descriptions (
            owner_type TEXT NOT NULL, owner_id INTEGER NOT NULL, area_key TEXT NOT NULL,
            description TEXT NOT NULL, description_es TEXT NOT NULL,
            PRIMARY KEY(owner_type, owner_id, area_key))');
        $this->addSql('PRAGMA user_version = 12');
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException();
    }
}

<?php

namespace LocalPhotos;

use Doctrine\DBAL\Platforms\SqlitePlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261226000800 extends AbstractMigration
{
    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof SqlitePlatform);
        $this->addSql('CREATE TABLE IF NOT EXISTS tour_photo (
            photo_id TEXT PRIMARY KEY REFERENCES photos(id),
            position INTEGER NOT NULL,
            cover INTEGER NOT NULL DEFAULT 0)');
        $this->addSql('PRAGMA user_version = 8');
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException();
    }
}

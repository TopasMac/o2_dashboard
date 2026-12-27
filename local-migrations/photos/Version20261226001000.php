<?php

namespace LocalPhotos;

use Doctrine\DBAL\Platforms\SqlitePlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261226001000 extends AbstractMigration
{
    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof SqlitePlatform);
        $this->addSql('CREATE TABLE IF NOT EXISTS photo_upload_names (
            photo_id TEXT PRIMARY KEY REFERENCES photos(id),
            filename TEXT NOT NULL)');
        $this->addSql('PRAGMA user_version = 10');
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException();
    }
}

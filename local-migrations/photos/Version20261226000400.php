<?php

namespace LocalPhotos;

use Doctrine\DBAL\Platforms\SqlitePlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261226000400 extends AbstractMigration
{
    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof SqlitePlatform);
        $this->addSql("INSERT OR IGNORE INTO room_type VALUES ('office','Office',0,0)");
        $this->addSql('CREATE TABLE IF NOT EXISTS unit_configuration (
            unit_id INTEGER PRIMARY KEY REFERENCES room_plan(unit_id),
            layout TEXT NOT NULL, verified_at TEXT, verified_by INTEGER, verifier TEXT)');
        $this->addSql('PRAGMA user_version = 4');
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException();
    }
}

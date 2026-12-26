<?php

namespace LocalPhotos;

use Doctrine\DBAL\Platforms\SqlitePlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261226000200 extends AbstractMigration
{
    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof SqlitePlatform);
        $this->addSql("CREATE TABLE IF NOT EXISTS picture_channels (
            unit_id INTEGER NOT NULL, channel TEXT NOT NULL CHECK(channel IN ('Internal','Airbnb','HausIn')),
            file_id TEXT NOT NULL REFERENCES photos(id), position INTEGER NOT NULL, main INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY(unit_id,channel,file_id))");
        $this->addSql('CREATE UNIQUE INDEX IF NOT EXISTS channel_main ON picture_channels(unit_id,channel) WHERE main=1');
        $this->addSql('PRAGMA user_version = 2');
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException();
    }
}

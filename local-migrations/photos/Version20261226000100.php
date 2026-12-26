<?php

namespace LocalPhotos;

use Doctrine\DBAL\Platforms\SqlitePlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

// Isolated local registry only. Never part of the application's MySQL migration chain.
final class Version20261226000100 extends AbstractMigration
{
    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof SqlitePlatform);
        $this->addSql("CREATE TABLE IF NOT EXISTS files (
            id TEXT PRIMARY KEY, purpose TEXT NOT NULL, creator INTEGER NOT NULL,
            created TEXT DEFAULT CURRENT_TIMESTAMP)");
        $this->addSql("CREATE TABLE IF NOT EXISTS objects (
            file_id TEXT REFERENCES files(id), variant TEXT NOT NULL, mime TEXT NOT NULL,
            checksum TEXT NOT NULL, size INTEGER NOT NULL, width INTEGER,
            height INTEGER, bytes BLOB NOT NULL, PRIMARY KEY(file_id, variant))");
        $this->addSql("CREATE TABLE IF NOT EXISTS photos (
            id TEXT PRIMARY KEY REFERENCES files(id), owner_type TEXT NOT NULL CHECK(owner_type IN ('unit','condo')),
            owner_id INTEGER NOT NULL, position INTEGER NOT NULL, cover INTEGER DEFAULT 0,
            archived INTEGER DEFAULT 0, division TEXT DEFAULT '', caption TEXT DEFAULT '',
            alt TEXT DEFAULT '', labels TEXT DEFAULT '[]')");
        $this->addSql('CREATE INDEX IF NOT EXISTS gallery ON photos(owner_type,owner_id,archived,position)');
        $this->addSql('CREATE UNIQUE INDEX IF NOT EXISTS one_cover ON photos(owner_type,owner_id) WHERE cover=1');
        $this->addSql('CREATE TABLE IF NOT EXISTS file_events (
            file_id TEXT REFERENCES files(id), actor INTEGER NOT NULL, action TEXT NOT NULL,
            created TEXT DEFAULT CURRENT_TIMESTAMP)');
        $this->addSql('PRAGMA user_version = 1');
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException();
    }
}

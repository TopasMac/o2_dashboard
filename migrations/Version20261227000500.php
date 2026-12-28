<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Platforms\AbstractMySQLPlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261227000500 extends AbstractMigration
{
    private const TABLES = ['media_cleanup','media_event','media_channel','media_description','media_variant','media_asset','media_import'];

    public function getDescription(): string
    {
        return 'Private property photo metadata, assignments, channels, audit and cleanup. No object transfer.';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof AbstractMySQLPlatform, 'Requires MySQL 8.');
        $options = ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin';
        $this->addSql("CREATE TABLE media_import (
            generation CHAR(32) PRIMARY KEY,
            source_digest CHAR(64) NOT NULL UNIQUE,
            revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
            state VARCHAR(12) NOT NULL CHECK (state IN ('staging','ready')),
            created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        )".$options);
        $this->addSql("CREATE TABLE media_asset (
            id CHAR(32) PRIMARY KEY,
            generation CHAR(32) NOT NULL,
            unit_id INT, condo_id INT, room_id INT, area_id INT,
            state VARCHAR(12) NOT NULL CHECK (state IN ('ready','archived','deleted')),
            revision INT UNSIGNED NOT NULL DEFAULT 1 CHECK (revision > 0),
            creator INT NOT NULL, created_at DATETIME NOT NULL,
            original_name VARCHAR(1024), original_hash CHAR(64) NOT NULL,
            live_hash CHAR(64) GENERATED ALWAYS AS (IF(state='deleted',NULL,original_hash)) STORED,
            position INT NOT NULL, cover BOOLEAN NOT NULL,
            tour_position INT, tour_cover BOOLEAN NOT NULL,
            division VARCHAR(100) NOT NULL,
            caption TEXT NOT NULL, caption_es TEXT NOT NULL,
            alt TEXT NOT NULL, alt_es TEXT NOT NULL,
            labels JSON NOT NULL, recommendation JSON,
            CHECK ((unit_id IS NULL) <> (condo_id IS NULL)),
            CHECK (room_id IS NULL OR unit_id IS NOT NULL),
            CHECK (area_id IS NULL OR condo_id IS NOT NULL),
            CHECK (cover IN (0,1) AND tour_cover IN (0,1)),
            UNIQUE (unit_id,live_hash), UNIQUE (condo_id,live_hash),
            INDEX (unit_id,state,position), INDEX (condo_id,state,position),
            FOREIGN KEY (generation) REFERENCES media_import(generation),
            FOREIGN KEY (unit_id) REFERENCES unit(id),
            FOREIGN KEY (condo_id) REFERENCES condo(id),
            FOREIGN KEY (unit_id,room_id) REFERENCES unit_room(unit_id,id),
            FOREIGN KEY (condo_id,area_id) REFERENCES condo_area(condo_id,id)
        )".$options);
        $this->addSql("CREATE TABLE media_variant (
            asset_id CHAR(32) NOT NULL, variant VARCHAR(12) NOT NULL,
            object_key VARCHAR(80) NOT NULL UNIQUE,
            checksum CHAR(64) NOT NULL, byte_size INT UNSIGNED NOT NULL,
            mime VARCHAR(32) NOT NULL, width INT UNSIGNED NOT NULL, height INT UNSIGNED NOT NULL,
            PRIMARY KEY (asset_id,variant),
            CHECK (variant IN ('original','preview','thumbnail')),
            CHECK (mime IN ('image/jpeg','image/png','image/webp')),
            CHECK (width>0 AND height>0 AND byte_size>0),
            FOREIGN KEY (asset_id) REFERENCES media_asset(id)
        )".$options);
        $this->addSql("CREATE TABLE media_description (
            id INT AUTO_INCREMENT PRIMARY KEY,
            room_id INT UNIQUE, area_id INT UNIQUE,
            description TEXT NOT NULL, description_es TEXT NOT NULL,
            CHECK ((room_id IS NULL) <> (area_id IS NULL)),
            FOREIGN KEY (room_id) REFERENCES unit_room(id),
            FOREIGN KEY (area_id) REFERENCES condo_area(id)
        )".$options);
        $this->addSql("CREATE TABLE media_channel (
            unit_id INT NOT NULL, channel VARCHAR(10) NOT NULL,
            asset_id CHAR(32) NOT NULL, position INT NOT NULL, is_main BOOLEAN NOT NULL,
            main_slot TINYINT GENERATED ALWAYS AS (IF(is_main=1,1,NULL)) STORED,
            PRIMARY KEY (unit_id,channel,asset_id),
            UNIQUE (unit_id,channel,main_slot), UNIQUE (unit_id,channel,position),
            CHECK (channel IN ('Internal','Airbnb','HausIn') AND is_main IN (0,1)),
            FOREIGN KEY (unit_id) REFERENCES unit(id),
            FOREIGN KEY (asset_id) REFERENCES media_asset(id)
        )".$options);
        // Deleted pilot objects have audit events but no surviving owner or photo record.
        $this->addSql("CREATE TABLE media_event (
            id BIGINT AUTO_INCREMENT PRIMARY KEY,
            asset_id CHAR(32) NOT NULL, actor INT NOT NULL,
            action VARCHAR(255) NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            INDEX (asset_id,id)
        )".$options);
        $this->addSql("CREATE TABLE media_cleanup (
            asset_id CHAR(32) PRIMARY KEY,
            queued_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (asset_id) REFERENCES media_asset(id)
        )".$options);
    }

    public function down(Schema $schema): void
    {
        foreach (self::TABLES as $table) {
            $this->abortIf((bool)$this->connection->fetchOne("SELECT 1 FROM $table LIMIT 1"), 'Preserve populated media tables.');
        }
        foreach (self::TABLES as $table) {
            $this->addSql("DROP TABLE $table");
        }
    }
}

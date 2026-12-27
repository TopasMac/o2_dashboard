<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Platforms\AbstractMySQLPlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261227000400 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add unit layouts, rooms, beds and condo amenities and coordinates. No automatic data transfer.';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof AbstractMySQLPlatform, 'Requires MySQL 8.');
        $this->addSql("CREATE TABLE unit_layout (
            unit_id INT PRIMARY KEY,
            revision INT UNSIGNED NOT NULL CHECK (revision > 0),
            state VARCHAR(12) NOT NULL CHECK (state IN ('suggested','configured')),
            bedroom TINYINT UNSIGNED CHECK (bedroom <= 4),
            bathroom TINYINT UNSIGNED CHECK (bathroom <= 50),
            half_bath TINYINT UNSIGNED CHECK (half_bath <= 50),
            pax SMALLINT UNSIGNED CHECK (pax BETWEEN 1 AND 999),
            living TINYINT UNSIGNED CHECK (living <= 1),
            laundry TINYINT UNSIGNED CHECK (laundry <= 1),
            rooftop TINYINT UNSIGNED CHECK (rooftop <= 1),
            parking TINYINT UNSIGNED CHECK (parking <= 1),
            pool TINYINT UNSIGNED CHECK (pool <= 2),
            dining TINYINT UNSIGNED CHECK (dining <= 2),
            office TINYINT UNSIGNED CHECK (office <= 2),
            cooking VARCHAR(16) CHECK (cooking IN ('kitchen','kitchenette')),
            outdoor VARCHAR(12) CHECK (outdoor IN ('none','balcony','terrace','both')),
            FOREIGN KEY (unit_id) REFERENCES unit(id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin");

        $this->addSql("CREATE TABLE unit_room (
            id INT AUTO_INCREMENT PRIMARY KEY,
            unit_id INT NOT NULL,
            room_type VARCHAR(24) NOT NULL,
            room_number TINYINT UNSIGNED NOT NULL CHECK (room_number > 0),
            active TINYINT NOT NULL CHECK (active IN (0,1)),
            active_number TINYINT UNSIGNED GENERATED ALWAYS AS (IF(active=1,room_number,NULL)) STORED,
            UNIQUE (unit_id,room_type,active_number),
            UNIQUE (unit_id,id),
            FOREIGN KEY (unit_id) REFERENCES unit_layout(unit_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin");

        $this->addSql("CREATE TABLE unit_room_bed (
            room_id INT NOT NULL,
            bed_type VARCHAR(16) NOT NULL CHECK (bed_type IN ('king','queen','single','double','bunk','sofa_bed')),
            quantity TINYINT UNSIGNED NOT NULL CHECK (quantity BETWEEN 1 AND 99),
            PRIMARY KEY (room_id,bed_type),
            FOREIGN KEY (room_id) REFERENCES unit_room(id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin");

        $this->addSql('CREATE TABLE condo_configuration (
            condo_id INT PRIMARY KEY,
            revision INT UNSIGNED NOT NULL CHECK (revision > 0),
            latitude DECIMAL(10,7),
            longitude DECIMAL(10,7),
            CHECK ((latitude IS NULL) = (longitude IS NULL)),
            CHECK (latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180),
            FOREIGN KEY (condo_id) REFERENCES condo(id)
        ) ENGINE=InnoDB');

        $this->addSql("CREATE TABLE condo_area (
            id INT AUTO_INCREMENT PRIMARY KEY,
            condo_id INT NOT NULL,
            code VARCHAR(24) NOT NULL,
            answer VARCHAR(12),
            notes VARCHAR(500),
            UNIQUE (condo_id,code),
            UNIQUE (condo_id,id),
            CHECK (code IN ('pool','rooftopPool','parking','gym','kids','work','spa','security','frontDesk','laundryRoom')),
            CHECK (answer IS NULL OR CASE
                WHEN code='parking' THEN answer IN ('assigned','none','firstCome')
                WHEN code IN ('pool','rooftopPool') THEN answer REGEXP '^(0|[1-9][0-9]?)$'
                ELSE answer IN ('0','1') END),
            FOREIGN KEY (condo_id) REFERENCES condo_configuration(condo_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin");
    }

    public function down(Schema $schema): void
    {
        foreach (['unit_layout','condo_configuration'] as $parent) {
            $this->abortIf((bool)$this->connection->fetchOne("SELECT 1 FROM $parent LIMIT 1"), 'Keep populated configuration tables during application rollback.');
        }
        foreach (['condo_area','condo_configuration','unit_room_bed','unit_room','unit_layout'] as $table) {
            $this->addSql("DROP TABLE $table");
        }
    }
}

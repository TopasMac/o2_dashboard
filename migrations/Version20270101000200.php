<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101000200 extends AbstractMigration
{
    public function getDescription(): string { return 'Add shared minimum rules for alternative unit amenities'; }
    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE unit_amenity_group (
            id INT AUTO_INCREMENT PRIMARY KEY,
            en VARCHAR(120) NOT NULL UNIQUE,
            es VARCHAR(120) NOT NULL UNIQUE,
            active BOOLEAN NOT NULL,
            revision INT UNSIGNED NOT NULL,
            settings JSON NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci');
        $this->addSql("ALTER TABLE unit_amenity_catalog
            ADD group_id INT NULL,
            ADD CONSTRAINT fk_amenity_group FOREIGN KEY (group_id) REFERENCES unit_amenity_group(id),
            ADD CONSTRAINT chk_amenity_group_item CHECK (group_id IS NULL OR kind='item')");
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int)$this->connection->fetchOne('SELECT COUNT(*) FROM unit_amenity_group') > 0,
            'Preserve the populated alternative groups.');
        $this->addSql('ALTER TABLE unit_amenity_catalog DROP FOREIGN KEY fk_amenity_group,
            DROP CHECK chk_amenity_group_item, DROP COLUMN group_id');
        $this->addSql('DROP TABLE unit_amenity_group');
    }
}

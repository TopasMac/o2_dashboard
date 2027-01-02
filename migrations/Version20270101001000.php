<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101001000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Store mixed purchase sets and per-item cost allocations for each price revision';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE unit_amenity_cost ADD set_name VARCHAR(150) DEFAULT NULL');
        $this->addSql("CREATE TABLE unit_amenity_cost_part (
            cost_id INT NOT NULL,
            item_id INT NOT NULL,
            qty INT UNSIGNED NOT NULL,
            allocated_cents INT UNSIGNED NULL,
            selling_cents INT UNSIGNED NULL,
            PRIMARY KEY (cost_id, item_id),
            FOREIGN KEY (cost_id) REFERENCES unit_amenity_cost(id),
            FOREIGN KEY (item_id) REFERENCES unit_amenity_catalog(id),
            CHECK (qty > 0),
            CHECK ((allocated_cents IS NULL) = (selling_cents IS NULL))
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci");
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int) $this->connection->fetchOne('SELECT COUNT(*) FROM unit_amenity_cost_part') > 0,
            'Preserve saved set contents and allocations.');
        $this->addSql('DROP TABLE unit_amenity_cost_part');
        $this->addSql('ALTER TABLE unit_amenity_cost DROP COLUMN set_name');
    }
}

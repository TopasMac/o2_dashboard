<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101000900 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Store amenity costs in MXN centavos and per-room onboarding pillow sizes';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql("CREATE TABLE unit_amenity_cost (
            id INT AUTO_INCREMENT PRIMARY KEY,
            item_id INT NOT NULL,
            unit ENUM('each','set') NOT NULL,
            provider VARCHAR(150) NOT NULL,
            website VARCHAR(2048) NULL,
            purchase_cents INT UNSIGNED NOT NULL,
            package_qty INT UNSIGNED NOT NULL,
            selling_cents INT UNSIGNED NOT NULL,
            reviewed_on DATE NOT NULL,
            notes VARCHAR(2000) NULL,
            active BOOLEAN NOT NULL,
            revision INT UNSIGNED NOT NULL DEFAULT 1,
            active_item INT GENERATED ALWAYS AS (IF(active, item_id, NULL)) STORED,
            UNIQUE (active_item),
            FOREIGN KEY (item_id) REFERENCES unit_amenity_catalog(id),
            CHECK (package_qty > 0 AND purchase_cents > 0)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci");
        $this->addSql('ALTER TABLE onboarding_assessment ADD pillow_sizes JSON DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException('Preserve pillow sizes and supplier price history.');
    }
}

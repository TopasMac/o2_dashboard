<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101000800 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Classify amenity procurement by stable item ID';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        // Stable initial item IDs: kitchen towel, pillowcase, fitted and flat sheets, bathroom linens.
        $standard = '66,85,86,87,88,89,90,91,92,93,136,137,138,139';
        $this->abortIf((int) $this->connection->fetchOne(
            "SELECT COUNT(*) FROM unit_amenity_catalog WHERE kind='item' AND id IN ($standard)"
        ) !== 14, 'Check the original linen and towel item IDs before assigning procurement.');
        $this->addSql("ALTER TABLE unit_amenity_catalog ADD procurement ENUM('on_request','standard') NULL");
        $this->addSql("UPDATE unit_amenity_catalog SET procurement=IF(id IN ($standard),'standard','on_request') WHERE kind='item'");
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException('Preserve item procurement choices.');
    }
}

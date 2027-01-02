<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101001100 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Keep the exact package selling price alongside the rounded per-unit amount';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE unit_amenity_cost ADD package_selling_cents INT UNSIGNED DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM unit_amenity_cost WHERE package_selling_cents IS NOT NULL'
        ) > 0, 'Preserve entered package selling prices.');
        $this->addSql('ALTER TABLE unit_amenity_cost DROP COLUMN package_selling_cents');
    }
}

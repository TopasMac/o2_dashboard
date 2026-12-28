<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Platforms\AbstractMySQLPlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261228000100 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add an optional per-unit common area access code.';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof AbstractMySQLPlatform, 'Requires MySQL 8.');
        $this->addSql('ALTER TABLE unit ADD common_area_code VARCHAR(255) DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((bool) $this->connection->fetchOne('SELECT 1 FROM unit WHERE common_area_code IS NOT NULL LIMIT 1'),
            'Preserve common area codes before reverting this migration.');
        $this->addSql('ALTER TABLE unit DROP COLUMN common_area_code');
    }
}

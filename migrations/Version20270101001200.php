<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101001200 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Allow one purchasing fallback per amenity without changing active prices';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE unit_amenity_cost
            ADD second_option BOOLEAN NOT NULL DEFAULT 0,
            ADD second_item INT GENERATED ALWAYS AS (IF(second_option, item_id, NULL)) STORED,
            ADD UNIQUE KEY uniq_amenity_second_item (second_item),
            ADD CONSTRAINT chk_amenity_cost_option CHECK (NOT (active AND second_option))');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM unit_amenity_cost WHERE second_option=1'
        ) > 0, 'Preserve selected second options.');
        $this->addSql('ALTER TABLE unit_amenity_cost DROP CHECK chk_amenity_cost_option,
            DROP INDEX uniq_amenity_second_item, DROP COLUMN second_item, DROP COLUMN second_option');
    }
}

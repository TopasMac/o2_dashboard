<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Platforms\AbstractMySQLPlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261229000200 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Support breakfast bars and optional dining seat counts in unit layouts.';
    }

    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof AbstractMySQLPlatform, 'Requires MySQL 8.');
        $checks = $this->connection->fetchAllKeyValue("SELECT t.constraint_name,c.check_clause
            FROM information_schema.table_constraints t JOIN information_schema.check_constraints c
            USING (constraint_schema,constraint_name) WHERE t.constraint_schema=DATABASE()
            AND t.table_name='unit_layout' AND t.constraint_type='CHECK'");
        foreach ($checks as $name=>$clause) {
            if (preg_replace('/[()\s`]/', '', $clause) !== 'dining<=2') continue;
            $old = $this->connection->quoteIdentifier($name);
            $this->addSql("ALTER TABLE unit_layout DROP CHECK $old,
                ADD COLUMN dining_seats SMALLINT UNSIGNED NULL,
                ADD CONSTRAINT chk_unit_dining_type CHECK (dining <= 3),
                ADD CONSTRAINT chk_unit_dining_seats CHECK (dining_seats IS NULL OR
                    (dining IS NOT NULL AND dining > 0 AND dining_seats BETWEEN 1 AND 999))");
            return;
        }
        $this->abortIf(true, 'Unexpected dining constraint. Inspect before changing it.');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((bool)$this->connection->fetchOne('SELECT 1 FROM unit_layout WHERE dining=3 OR dining_seats IS NOT NULL LIMIT 1'),
            'Review breakfast bars and dining seats before rollback.');
        $this->addSql('ALTER TABLE unit_layout DROP CHECK chk_unit_dining_type,
            DROP CHECK chk_unit_dining_seats, DROP COLUMN dining_seats,
            ADD CONSTRAINT chk_unit_dining_original CHECK (dining <= 2)');
    }
}

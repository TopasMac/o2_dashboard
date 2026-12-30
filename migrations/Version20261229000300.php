<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Platforms\AbstractMySQLPlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261229000300 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Distinguish units without a kitchen from unanswered kitchen settings.';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof AbstractMySQLPlatform, 'Requires MySQL 8.');
        $checks = $this->connection->fetchAllKeyValue("SELECT t.constraint_name,c.check_clause
            FROM information_schema.table_constraints t JOIN information_schema.check_constraints c
            USING (constraint_schema,constraint_name) WHERE t.constraint_schema=DATABASE()
            AND t.table_name='unit_layout' AND t.constraint_type='CHECK'");
        foreach ($checks as $name=>$clause) {
            $normalized = preg_replace('/[()\s`]|_utf8mb4/', '', $clause);
            if (stripslashes($normalized) !== "cookingin'kitchen','kitchenette'") continue;
            $old = $this->connection->quoteIdentifier($name);
            $this->addSql("ALTER TABLE unit_layout DROP CHECK $old,
                ADD CONSTRAINT chk_unit_cooking_options CHECK (cooking IN ('kitchen','kitchenette','none'))");
            return;
        }
        $this->abortIf(true, 'Unexpected kitchen constraint. Inspect before changing it.');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((bool)$this->connection->fetchOne("SELECT 1 FROM unit_layout WHERE cooking='none' LIMIT 1"),
            'Review units without a kitchen before rollback.');
        $this->addSql("ALTER TABLE unit_layout DROP CHECK chk_unit_cooking_options,
            ADD CONSTRAINT chk_unit_cooking_original CHECK (cooking IN ('kitchen','kitchenette'))");
    }
}

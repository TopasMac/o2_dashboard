<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Platforms\AbstractMySQLPlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261229000100 extends AbstractMigration
{
    private const OLD = [
        'condo_area'=>['code', 'pool,rooftopPool,parking,gym,kids,work,spa,security,frontDesk,laundryRoom'],
        'unit_layout'=>['outdoor', 'none,balcony,terrace,both'],
    ];
    private const EXTRA = ['condo_area'=>'exterior,gameRoom,garage,hotTub,movieTheater,rooftop,patio,elevator', 'unit_layout'=>'patio'];

    public function getDescription(): string
    {
        return 'Allow private patios and additional condo amenities including elevator without changing existing answers.';
    }

    public function isTransactional(): bool { return false; }
    public function up(Schema $schema): void { $this->replaceChecks(true); }
    public function down(Schema $schema): void { $this->replaceChecks(false); }

    private function replaceChecks(bool $expand): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof AbstractMySQLPlatform, 'Requires MySQL 8.');
        foreach (self::OLD as $table=>[$column, $old]) {
            $new = $old.','.self::EXTRA[$table];
            $allowed = "'".str_replace(',', "','", $expand ? $new : $old)."'";
            if (!$expand) {
                $this->abortIf((bool)$this->connection->fetchOne("SELECT 1 FROM $table WHERE $column NOT IN ($allowed) LIMIT 1"),
                    'Review new area values before rollback.');
            }
            $checks = $this->connection->fetchAllKeyValue("SELECT t.constraint_name,c.check_clause
                FROM information_schema.table_constraints t JOIN information_schema.check_constraints c
                USING (constraint_schema,constraint_name) WHERE t.constraint_schema=DATABASE()
                AND t.table_name=? AND t.constraint_type='CHECK'", [$table]);
            foreach ($checks as $name=>$clause) {
                $normalized = preg_replace('/[()\\s`]|_utf8mb4/', '', $clause);
                $values = str_replace("'", '', stripslashes($normalized));
                if ($values === $column.'in'.($expand ? $new : $old)) continue 2;
                if ($values !== $column.'in'.($expand ? $old : $new)) continue;
                $constraint = $this->connection->quoteIdentifier($name);
                $suffix = $expand ? 'expanded' : 'original';
                $this->addSql("ALTER TABLE $table DROP CHECK $constraint,
                    ADD CONSTRAINT chk_{$table}_{$column}_$suffix CHECK ($column IN ($allowed))");
                continue 2;
            }
            $this->abortIf(true, "Unexpected $table check constraint. Inspect before changing it.");
        }
    }
}

<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261219000400 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add optional completion-driven recurrence and unique successor links to private tasks.';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql(<<<'SQL'
            ALTER TABLE my_task
                ADD repeat_rule VARCHAR(8) DEFAULT NULL,
                ADD repeat_anchor DATE DEFAULT NULL COMMENT '(DC2Type:date_immutable)',
                ADD scheduled_date DATE DEFAULT NULL COMMENT '(DC2Type:date_immutable)',
                ADD previous_task_id INT DEFAULT NULL,
                ADD generation_state VARCHAR(8) DEFAULT NULL,
                ADD UNIQUE INDEX uniq_my_task_predecessor (previous_task_id),
                ADD CONSTRAINT fk_my_task_previous FOREIGN KEY (previous_task_id) REFERENCES my_task (id) ON DELETE RESTRICT,
                ADD CONSTRAINT chk_my_task_repeat CHECK (
                    (repeat_rule IS NULL AND repeat_anchor IS NULL AND scheduled_date IS NULL) OR
                    (repeat_rule IS NOT NULL AND repeat_rule IN ('daily','weekly','monthly','yearly')
                     AND repeat_anchor IS NOT NULL AND scheduled_date IS NOT NULL AND due_date IS NOT NULL)
                )
            SQL);
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(true, 'Retain task recurrence and occurrence history during rollback.');
    }
}

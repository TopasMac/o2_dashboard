<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261219000200 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Store private My Tasks notes and transitions without rewriting existing tasks.';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql(<<<'SQL'
            CREATE TABLE my_task_activity (
                id INT AUTO_INCREMENT PRIMARY KEY,
                task_id INT NOT NULL,
                kind VARCHAR(16) NOT NULL,
                note LONGTEXT DEFAULT NULL,
                changes JSON NOT NULL,
                recorded_at DATETIME DEFAULT NULL COMMENT '(DC2Type:datetime_immutable)',
                INDEX idx_task_activity (task_id, id),
                CONSTRAINT fk_task_activity_task FOREIGN KEY (task_id) REFERENCES my_task (id) ON DELETE RESTRICT
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            SQL);
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(true, 'Keep task history on application rollback.');
    }
}

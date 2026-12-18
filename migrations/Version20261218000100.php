<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261218000100 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Create private administrator tasks independently of employee tasks and financial allocations.';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql(<<<'SQL'
            CREATE TABLE my_task (
                id INT AUTO_INCREMENT PRIMARY KEY,
                created_by_id INT NOT NULL,
                assigned_to_id INT NOT NULL,
                title VARCHAR(255) NOT NULL,
                description VARCHAR(500) DEFAULT NULL,
                notes LONGTEXT DEFAULT NULL,
                association_type VARCHAR(16) DEFAULT NULL,
                unit_id INT DEFAULT NULL,
                due_date DATE DEFAULT NULL COMMENT '(DC2Type:date_immutable)',
                priority VARCHAR(8) NOT NULL DEFAULT 'normal',
                status VARCHAR(16) NOT NULL DEFAULT 'pending',
                created_at DATETIME NOT NULL COMMENT '(DC2Type:datetime_immutable)',
                updated_at DATETIME NOT NULL COMMENT '(DC2Type:datetime_immutable)',
                completed_at DATETIME DEFAULT NULL COMMENT '(DC2Type:datetime_immutable)',
                INDEX idx_my_task_owner (assigned_to_id, status, due_date, id),
                INDEX idx_my_task_creator (created_by_id),
                INDEX idx_my_task_unit (unit_id),
                CONSTRAINT fk_my_task_creator FOREIGN KEY (created_by_id) REFERENCES user (id) ON DELETE RESTRICT,
                CONSTRAINT fk_my_task_owner FOREIGN KEY (assigned_to_id) REFERENCES user (id) ON DELETE RESTRICT,
                CONSTRAINT fk_my_task_unit FOREIGN KEY (unit_id) REFERENCES unit (id) ON DELETE RESTRICT,
                CONSTRAINT chk_my_task_link CHECK (
                    (association_type IS NULL AND unit_id IS NULL) OR
                    (association_type IS NOT NULL AND (
                        (association_type IN ('hausin','housekeepers') AND unit_id IS NULL) OR
                        (association_type = 'unit' AND unit_id IS NOT NULL)
                    ))
                ),
                CONSTRAINT chk_my_task_priority CHECK (priority IN ('normal','high')),
                CONSTRAINT chk_my_task_status CHECK (status IN ('pending','in_progress','completed','cancelled')),
                CONSTRAINT chk_my_task_completion CHECK ((status = 'completed') = (completed_at IS NOT NULL))
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            SQL);
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(true, 'Keep private task history when rolling back the application.');
    }
}

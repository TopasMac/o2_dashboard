<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261219000300 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Retain previous task note text privately on edits and deletions.';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql(<<<'SQL'
            CREATE TABLE my_task_note_revision (
                id INT AUTO_INCREMENT PRIMARY KEY,
                activity_id INT NOT NULL,
                previous_note LONGTEXT NOT NULL,
                changed_at DATETIME NOT NULL COMMENT '(DC2Type:datetime_immutable)',
                INDEX idx_task_note_revision (activity_id, id),
                CONSTRAINT fk_task_note_revision FOREIGN KEY (activity_id) REFERENCES my_task_activity (id) ON DELETE RESTRICT
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            SQL);
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(true, 'Keep task history on application rollback.');
    }
}

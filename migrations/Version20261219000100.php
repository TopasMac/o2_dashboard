<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261219000100 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Allow Waiting as an open My Tasks status.';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql(<<<'SQL'
            ALTER TABLE my_task DROP CHECK chk_my_task_status,
                ADD CONSTRAINT chk_my_task_status_v2 CHECK (status IN ('pending','in_progress','waiting','completed','cancelled'))
            SQL);
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((bool) $this->connection->fetchOne("SELECT 1 FROM my_task WHERE status = 'waiting' LIMIT 1"),
            'Resolve waiting tasks before restoring the previous status constraint.');
        $this->addSql(<<<'SQL'
            ALTER TABLE my_task DROP CHECK chk_my_task_status_v2,
                ADD CONSTRAINT chk_my_task_status CHECK (status IN ('pending','in_progress','completed','cancelled'))
            SQL);
    }
}

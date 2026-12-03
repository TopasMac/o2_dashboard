<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261202000100 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add Service Job completion actor, UTC timestamp and separate worker notes; preserve historical unknown completions';
    }

    public function up(Schema $schema): void
    {
        $this->addSql("ALTER TABLE service_job ADD done_by_user_id INT DEFAULT NULL, ADD done_at DATETIME DEFAULT NULL COMMENT '(DC2Type:service_job_utc_datetime)', ADD worker_notes LONGTEXT DEFAULT NULL, ADD INDEX IDX_SERVICE_JOB_DONE_BY (done_by_user_id), ADD CONSTRAINT FK_SERVICE_JOB_DONE_BY FOREIGN KEY (done_by_user_id) REFERENCES user (id) ON DELETE RESTRICT");
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(true, 'Forward-only: retain completion attribution and worker notes on application rollback.');
    }
}

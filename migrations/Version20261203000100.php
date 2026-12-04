<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261203000100 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add authenticated cleaning completion user and UTC audit time; retain legacy employee/time without backfilling';
    }

    public function up(Schema $schema): void
    {
        $this->addSql("ALTER TABLE hk_cleanings ADD done_by_user_id INT DEFAULT NULL, ADD completion_recorded_at DATETIME DEFAULT NULL COMMENT '(DC2Type:cleaning_utc_datetime)', ADD INDEX IDX_HK_CLEANING_DONE_USER (done_by_user_id), ADD CONSTRAINT FK_HK_CLEANING_DONE_USER FOREIGN KEY (done_by_user_id) REFERENCES user (id) ON DELETE RESTRICT");
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(true, 'Forward-only: retain completion attribution on application rollback.');
    }
}

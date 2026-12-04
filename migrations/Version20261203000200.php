<?php
namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261203000200 extends AbstractMigration
{
    public function getDescription(): string { return 'Durable task completion delivery/suppression ledger; baseline existing completed tasks without sending'; }
    public function up(Schema $schema): void
    {
        $this->addSql("CREATE TABLE completion_notification (event_id VARCHAR(80) NOT NULL, state VARCHAR(20) NOT NULL, payload JSON DEFAULT NULL, attempts INT NOT NULL DEFAULT 0, next_attempt_at DATETIME DEFAULT NULL, delivered_at DATETIME DEFAULT NULL, created_at DATETIME NOT NULL, PRIMARY KEY(event_id), INDEX IDX_COMPLETION_PENDING (state, next_attempt_at)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB");
        $this->addSql("INSERT INTO completion_notification (event_id, state, created_at) SELECT CONCAT('cleaning:', id), 'historical', UTC_TIMESTAMP() FROM hk_cleanings WHERE status = 'done' OR done_at IS NOT NULL OR completion_recorded_at IS NOT NULL");
        $this->addSql("INSERT INTO completion_notification (event_id, state, created_at) SELECT CONCAT('service_job:', id), 'historical', UTC_TIMESTAMP() FROM service_job WHERE status = 'done' OR done_at IS NOT NULL");
    }
    public function down(Schema $schema): void { $this->abortIf(true, 'Retain the ledger to prevent duplicate notifications after rollback.'); }
}

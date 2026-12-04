<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261204000100 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add persistent dashboard notifications and recipient read/archive state; no historical backfill';
    }

    public function up(Schema $schema): void
    {
        $this->addSql("CREATE TABLE notification (id INT AUTO_INCREMENT NOT NULL, source VARCHAR(32) COLLATE utf8mb4_bin NOT NULL, notification_type VARCHAR(64) COLLATE utf8mb4_bin NOT NULL, external_id VARCHAR(128) COLLATE utf8mb4_bin NOT NULL, title VARCHAR(255) NOT NULL, message LONGTEXT NOT NULL, priority VARCHAR(16) NOT NULL, action_url VARCHAR(2048) DEFAULT NULL, action_label VARCHAR(100) DEFAULT NULL, payload JSON NOT NULL, email_received_at DATETIME NOT NULL COMMENT '(DC2Type:datetime_immutable)', received_at DATETIME NOT NULL COMMENT '(DC2Type:datetime_immutable)', UNIQUE INDEX uniq_notification_event (source, notification_type, external_id), PRIMARY KEY(id)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB");
        $this->addSql("CREATE TABLE notification_user_state (notification_id INT NOT NULL, user_id INT NOT NULL, read_at DATETIME DEFAULT NULL COMMENT '(DC2Type:datetime_immutable)', archived_at DATETIME DEFAULT NULL COMMENT '(DC2Type:datetime_immutable)', auto_archive_at DATETIME NOT NULL COMMENT '(DC2Type:datetime_immutable)', INDEX idx_notification_inbox (user_id, archived_at, notification_id), INDEX idx_notification_expiry (archived_at, auto_archive_at), PRIMARY KEY(notification_id, user_id), CONSTRAINT FK_NOTIFICATION_STATE_EVENT FOREIGN KEY (notification_id) REFERENCES notification (id) ON DELETE RESTRICT, CONSTRAINT FK_NOTIFICATION_STATE_USER FOREIGN KEY (user_id) REFERENCES user (id) ON DELETE CASCADE) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB");
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(true, 'Forward-only: retain notification content and recipient history on application rollback.');
    }
}

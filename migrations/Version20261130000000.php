<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261130000000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add private per-user read and dismissed alert occurrence state; preserve legacy dismissal tables';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE alert_user_state (user_id INT NOT NULL, occurrence_key VARCHAR(191) NOT NULL, read_at DATETIME DEFAULT NULL COMMENT \'(DC2Type:datetime_immutable)\', dismissed_at DATETIME DEFAULT NULL COMMENT \'(DC2Type:datetime_immutable)\', PRIMARY KEY(user_id, occurrence_key), CONSTRAINT FK_ALERT_STATE_USER FOREIGN KEY (user_id) REFERENCES user (id) ON DELETE CASCADE) DEFAULT CHARACTER SET utf8mb4 COLLATE `utf8mb4_unicode_ci` ENGINE = InnoDB');
    }

    public function down(Schema $schema): void
    {
        // Retain state on code rollback. Destructive table removal requires a separate reviewed operation.
        $this->abortIf(true, 'Forward-only: preserve alert interaction history when rolling back application code.');
    }
}

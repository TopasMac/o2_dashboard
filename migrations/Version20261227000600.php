<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Platforms\AbstractMySQLPlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261227000600 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Record interrupted property uploads and schedule retryable private file deletions.';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof AbstractMySQLPlatform, 'Requires MySQL 8.');
        $this->addSql('CREATE TABLE media_pending_upload (
            object_key VARCHAR(80) PRIMARY KEY,
            checksum CHAR(64) NOT NULL,
            registered_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            retry_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            attempts INT UNSIGNED NOT NULL DEFAULT 0,
            INDEX pending_due (retry_at,object_key)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin');
        $this->addSql('ALTER TABLE media_cleanup ADD retry_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            ADD attempts INT UNSIGNED NOT NULL DEFAULT 0, ADD INDEX cleanup_due (retry_at,asset_id)');
    }

    public function down(Schema $schema): void
    {
        foreach (['media_pending_upload','media_cleanup'] as $table) {
            $this->abortIf((bool)$this->connection->fetchOne("SELECT 1 FROM $table LIMIT 1"), 'Resolve pending media jobs first.');
        }
        $this->addSql('ALTER TABLE media_cleanup DROP INDEX cleanup_due, DROP COLUMN attempts, DROP COLUMN retry_at');
        $this->addSql('DROP TABLE media_pending_upload');
    }
}

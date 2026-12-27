<?php
namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261227000200 extends AbstractMigration
{
    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE website_inquiry (
            id CHAR(36) PRIMARY KEY, environment VARCHAR(16) NOT NULL, kind VARCHAR(10) NOT NULL,
            language CHAR(2) NOT NULL, email VARCHAR(254) NOT NULL, payload TEXT NOT NULL, created_at BIGINT NOT NULL
        )');
        $this->addSql('CREATE INDEX website_received ON website_inquiry (created_at)');
        $this->addSql('CREATE TABLE website_mail (
            inquiry_id CHAR(36) NOT NULL, audience VARCHAR(8) NOT NULL, attempts INT NOT NULL DEFAULT 0,
            due_at BIGINT NOT NULL, accepted_at BIGINT, PRIMARY KEY (inquiry_id, audience),
            FOREIGN KEY (inquiry_id) REFERENCES website_inquiry(id)
        )');
        $this->addSql('CREATE INDEX website_due ON website_mail (accepted_at, due_at)');
        $this->addSql('CREATE TABLE website_throttle (bucket CHAR(64) PRIMARY KEY, hits INT NOT NULL, expires_at BIGINT NOT NULL)');
        $this->addSql('CREATE INDEX website_expiry ON website_throttle (expires_at)');
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException('Preserve website inquiries.');
    }
}

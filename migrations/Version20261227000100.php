<?php
namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261227000100 extends AbstractMigration
{
    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE communications_checkpoint (id INT PRIMARY KEY, revision BIGINT NOT NULL, cursor_url TEXT, since_utc BIGINT)');
        $this->addSql('INSERT INTO communications_checkpoint (id,revision) VALUES (1,0)');
        $this->addSql('CREATE TABLE communications_inbox (message_key CHAR(64) PRIMARY KEY, payload LONGTEXT NOT NULL, received_at BIGINT NOT NULL, INDEX inbox_received (received_at)) CHARACTER SET utf8mb4');
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException('Preserve imported correspondence.');
    }
}

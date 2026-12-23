<?php

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261223000100 extends AbstractMigration
{
    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE device_session (
            id CHAR(32) PRIMARY KEY, user_id INT NOT NULL, kind VARCHAR(12) NOT NULL,
            device VARCHAR(80) NOT NULL, fingerprint CHAR(64) NOT NULL,
            secret_hash CHAR(64) NOT NULL, last_active BIGINT NOT NULL,
            desktop_owner INT DEFAULT NULL UNIQUE
        )');
        $this->addSql('CREATE INDEX device_session_user ON device_session (user_id)');
        $this->addSql('CREATE TABLE used_desktop_enrollment (digest CHAR(64) PRIMARY KEY)');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE device_session');
        $this->addSql('DROP TABLE used_desktop_enrollment');
    }
}

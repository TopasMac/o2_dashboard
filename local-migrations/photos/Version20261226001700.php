<?php

namespace LocalPhotos;

use Doctrine\DBAL\Platforms\SqlitePlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261226001700 extends AbstractMigration
{
    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof SqlitePlatform);
        $this->addSql("INSERT INTO room_type (code,name,repeatable,sleep) VALUES ('patio','Patio',0,0)");
        $this->addSql('PRAGMA user_version = 17');
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException();
    }
}

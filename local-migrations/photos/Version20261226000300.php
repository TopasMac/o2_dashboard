<?php

namespace LocalPhotos;

use Doctrine\DBAL\Platforms\SqlitePlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261226000300 extends AbstractMigration
{
    public function up(Schema $schema): void
    {
        $this->abortIf(!$this->connection->getDatabasePlatform() instanceof SqlitePlatform);
        $this->addSql('CREATE TABLE IF NOT EXISTS room_type (
            code TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, repeatable INTEGER NOT NULL, sleep INTEGER NOT NULL)');
        $this->addSql("INSERT OR IGNORE INTO room_type VALUES
            ('bedroom','Bedroom',1,1),('bathroom','Bathroom',1,0),('half_bath','Half Bathroom',1,0),
            ('studio','Studio',0,1),('living','Living Room',1,1),('dining','Dining Room',1,0),
            ('kitchen','Kitchen',0,0),('kitchenette','Kitchenette',0,0),('balcony','Balcony',1,0),
            ('terrace','Terrace',1,0),('rooftop','Rooftop',1,0),('laundry','Laundry Room',1,0),
            ('pool','Private Pool',1,0),('entrance','Entrance',0,0),('other','Other',1,1)");
        $this->addSql('CREATE TABLE IF NOT EXISTS room_plan (unit_id INTEGER PRIMARY KEY, revision INTEGER NOT NULL)');
        $this->addSql('CREATE TABLE IF NOT EXISTS unit_room (
            id INTEGER PRIMARY KEY, unit_id INTEGER NOT NULL REFERENCES room_plan(unit_id),
            type TEXT NOT NULL REFERENCES room_type(code), sequence INTEGER NOT NULL, position INTEGER NOT NULL,
            custom_name TEXT NOT NULL, display_name TEXT NOT NULL, is_primary INTEGER NOT NULL, active INTEGER NOT NULL)');
        $this->addSql('CREATE UNIQUE INDEX IF NOT EXISTS room_sequence ON unit_room(unit_id,type,sequence) WHERE active=1');
        $this->addSql('CREATE UNIQUE INDEX IF NOT EXISTS room_primary ON unit_room(unit_id,type) WHERE active=1 AND is_primary=1');
        $this->addSql('CREATE TABLE IF NOT EXISTS room_bed (
            room_id INTEGER REFERENCES unit_room(id), type TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity>0),
            PRIMARY KEY(room_id,type))');
        $this->addSql('CREATE TABLE IF NOT EXISTS photo_room (
            photo_id TEXT PRIMARY KEY REFERENCES photos(id), room_id INTEGER NOT NULL REFERENCES unit_room(id))');
        $this->addSql('PRAGMA user_version = 3');
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException();
    }
}

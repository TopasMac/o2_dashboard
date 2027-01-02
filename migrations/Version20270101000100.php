<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101000100 extends AbstractMigration
{
    public function getDescription(): string { return 'Create the empty unit amenity and category catalog'; }
    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql("CREATE TABLE unit_amenity_catalog (
            id INT AUTO_INCREMENT PRIMARY KEY,
            kind VARCHAR(12) NOT NULL,
            en VARCHAR(120) NOT NULL,
            es VARCHAR(120) NOT NULL,
            category_id INT NULL,
            active BOOLEAN NOT NULL,
            revision INT UNSIGNED NOT NULL,
            settings JSON NULL,
            UNIQUE (kind, en),
            UNIQUE (kind, es),
            FOREIGN KEY (category_id) REFERENCES unit_amenity_catalog(id),
            CHECK ((kind='category' AND category_id IS NULL AND settings IS NULL)
                OR (kind='item' AND category_id IS NOT NULL AND settings IS NOT NULL))
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci");
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int)$this->connection->fetchOne('SELECT COUNT(*) FROM unit_amenity_catalog') > 0,
            'Preserve the populated catalog.');
        $this->addSql('DROP TABLE unit_amenity_catalog');
    }
}

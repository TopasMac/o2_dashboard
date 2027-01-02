<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270102000100 extends AbstractMigration
{
    public function getDescription(): string { return 'Store an optional product brand independently of the cost provider'; }
    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE unit_amenity_cost ADD brand VARCHAR(150) DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int) $this->connection->fetchOne('SELECT COUNT(*) FROM unit_amenity_cost WHERE brand IS NOT NULL') > 0,
            'Preserve recorded brands on code rollback.');
        $this->addSql('ALTER TABLE unit_amenity_cost DROP COLUMN brand');
    }
}

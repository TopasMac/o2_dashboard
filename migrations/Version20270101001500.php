<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101001500 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Store selected on-request items and quantities on cost simulations';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE onboarding_assessment ADD requested_items JSON DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM onboarding_assessment WHERE requested_items IS NOT NULL'
        ) > 0, 'Preserve selected items.');
        $this->addSql('ALTER TABLE onboarding_assessment DROP COLUMN requested_items');
    }
}

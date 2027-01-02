<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101000500 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Identify saved prospect simulations by their PDF language';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE onboarding_assessment ADD simulation_language CHAR(2) DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM onboarding_assessment WHERE simulation_language IS NOT NULL'
        ) > 0, 'Preserve saved simulations.');
        $this->addSql('ALTER TABLE onboarding_assessment DROP COLUMN simulation_language');
    }
}

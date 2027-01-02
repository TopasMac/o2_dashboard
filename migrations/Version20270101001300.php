<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101001300 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Distinguish onboarding cost simulations and preserve nullable photography fees in MXN centavos';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE onboarding_assessment
            ADD cost_simulation BOOLEAN NOT NULL DEFAULT 0,
            ADD photography_cents INT UNSIGNED DEFAULT NULL,
            ADD CONSTRAINT chk_onboarding_cost_type CHECK (
                (cost_simulation=0 AND photography_cents IS NULL)
                OR (cost_simulation=1 AND simulation_language IS NOT NULL)
            )');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM onboarding_assessment WHERE cost_simulation=1'
        ) > 0, 'Preserve saved cost simulations.');
        $this->addSql('ALTER TABLE onboarding_assessment DROP CHECK chk_onboarding_cost_type,
            DROP COLUMN cost_simulation, DROP COLUMN photography_cents');
    }
}

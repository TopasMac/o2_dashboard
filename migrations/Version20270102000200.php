<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270102000200 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Store Standard quantity changes and exclusions on cost simulations';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE onboarding_assessment ADD standard_adjustments JSON DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM onboarding_assessment WHERE standard_adjustments IS NOT NULL'
        ) > 0, 'Preserve saved Standard adjustments.');
        $this->addSql('ALTER TABLE onboarding_assessment DROP COLUMN standard_adjustments');
    }
}

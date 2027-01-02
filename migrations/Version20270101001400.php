<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101001400 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Link one independent cost report to its source onboarding or equipment simulation';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE onboarding_assessment
            ADD cost_source_id INT DEFAULT NULL,
            ADD UNIQUE INDEX uniq_cost_source (cost_source_id),
            ADD CONSTRAINT fk_cost_source FOREIGN KEY (cost_source_id)
                REFERENCES onboarding_assessment (id) ON DELETE SET NULL');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM onboarding_assessment WHERE cost_source_id IS NOT NULL'
        ) > 0, 'Preserve linked cost reports.');
        $this->addSql('ALTER TABLE onboarding_assessment DROP FOREIGN KEY fk_cost_source,
            DROP INDEX uniq_cost_source, DROP COLUMN cost_source_id');
    }
}

<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101000700 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Keep the latest private PDF and its simulation revision';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE onboarding_assessment
            ADD guide_pdf MEDIUMBLOB DEFAULT NULL,
            ADD pdf_revision INT UNSIGNED DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM onboarding_assessment WHERE guide_pdf IS NOT NULL'
        ) > 0, 'Preserve saved simulation guides.');
        $this->addSql('ALTER TABLE onboarding_assessment DROP COLUMN guide_pdf, DROP COLUMN pdf_revision');
    }
}

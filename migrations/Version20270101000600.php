<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101000600 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Store optional simulation contacts and last save time in UTC';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE onboarding_assessment
            ADD client_name VARCHAR(160) DEFAULT NULL,
            ADD email VARCHAR(254) DEFAULT NULL,
            ADD phone VARCHAR(40) DEFAULT NULL,
            ADD updated_at DATETIME DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int) $this->connection->fetchOne(
            'SELECT COUNT(*) FROM onboarding_assessment
             WHERE client_name IS NOT NULL OR email IS NOT NULL OR phone IS NOT NULL OR updated_at IS NOT NULL'
        ) > 0, 'Preserve simulation contacts and dates.');
        $this->addSql('ALTER TABLE onboarding_assessment
            DROP COLUMN client_name, DROP COLUMN email, DROP COLUMN phone, DROP COLUMN updated_at');
    }
}

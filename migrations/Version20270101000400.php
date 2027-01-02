<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101000400 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Store standalone onboarding assessments before a unit exists';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE onboarding_assessment (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(120) NOT NULL,
            layout JSON NOT NULL,
            beds JSON NOT NULL,
            revision INT UNSIGNED NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_as_ci');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((int) $this->connection->fetchOne('SELECT COUNT(*) FROM onboarding_assessment') > 0,
            'Preserve saved onboarding assessments.');
        $this->addSql('DROP TABLE onboarding_assessment');
    }
}

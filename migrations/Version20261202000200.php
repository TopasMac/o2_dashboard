<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261202000200 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add employee-specific cleaning unit exclusions independently of Service Job assignments';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE employee_cleaning_unit_exclusion (employee_id INT NOT NULL, unit_id INT NOT NULL, PRIMARY KEY(employee_id, unit_id), INDEX IDX_CLEANING_EXCLUSION_UNIT (unit_id), CONSTRAINT FK_CLEANING_EXCLUSION_EMPLOYEE FOREIGN KEY (employee_id) REFERENCES employee (id) ON DELETE RESTRICT, CONSTRAINT FK_CLEANING_EXCLUSION_UNIT FOREIGN KEY (unit_id) REFERENCES unit (id) ON DELETE RESTRICT) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(true, 'Forward-only: preserve employee cleaning exclusions on application rollback.');
    }
}

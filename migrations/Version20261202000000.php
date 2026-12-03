<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261202000000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Optionally link an existing service provider to one employee without replacing provider records';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE service_providers ADD employee_id INT DEFAULT NULL, ADD UNIQUE INDEX UNIQ_SERVICE_PROVIDER_EMPLOYEE (employee_id), ADD CONSTRAINT FK_SERVICE_PROVIDER_EMPLOYEE FOREIGN KEY (employee_id) REFERENCES employee (id) ON DELETE RESTRICT');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(true, 'Forward-only: preserve employee links on code rollback. Removing the link requires a separate reviewed migration.');
    }
}

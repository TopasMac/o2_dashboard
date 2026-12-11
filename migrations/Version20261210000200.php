<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261210000200 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Link a service-job HK allocation to its optional Owners2 expense.';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE hktransactions
            ADD owners2_expense_id INT DEFAULT NULL,
            ADD UNIQUE INDEX uniq_hk_owners2_expense (owners2_expense_id),
            ADD CONSTRAINT fk_hk_owners2_expense FOREIGN KEY (owners2_expense_id) REFERENCES o2transactions (id)');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(true, 'Retain linked financial postings on application rollback.');
    }
}

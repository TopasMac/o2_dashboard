<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261219000500 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Retain structured Airbnb reservation inputs and MXN withholding details on new staging rows.';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql(<<<'SQL'
            ALTER TABLE airbnb_email_import
                ADD listing_id VARCHAR(64) DEFAULT NULL,
                ADD adults INT DEFAULT NULL,
                ADD children INT DEFAULT NULL,
                ADD currency CHAR(3) DEFAULT NULL,
                ADD room_fee_total DECIMAL(12,2) DEFAULT NULL,
                ADD host_taxes DECIMAL(12,2) DEFAULT NULL,
                ADD nightly_rate_adjustment DECIMAL(12,2) DEFAULT NULL,
                ADD monthly_discount DECIMAL(12,2) DEFAULT NULL,
                ADD weekly_discount DECIMAL(12,2) DEFAULT NULL,
                ADD host_service_fee DECIMAL(12,2) DEFAULT NULL,
                ADD airbnb_payout DECIMAL(12,2) DEFAULT NULL,
                ADD withholding_base DECIMAL(12,2) DEFAULT NULL,
                ADD income_tax_withheld DECIMAL(12,2) DEFAULT NULL,
                ADD vat_withheld DECIMAL(12,2) DEFAULT NULL,
                ADD import_method VARCHAR(30) DEFAULT NULL,
                ADD imported_at DATETIME DEFAULT NULL
            SQL);
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(true, 'Retain Airbnb financial history during application rollback.');
    }
}

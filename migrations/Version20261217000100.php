<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261217000100 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add the Client Airbnb commission for check-ins from November 2026.';
    }

    public function up(Schema $schema): void
    {
        $this->addSql(<<<'SQL'
            INSERT INTO booking_config
                (config_code, effective_date, default_tax_percentage, default_commission_percentage, notes)
            VALUES ('client_1126', '2026-11-01', 0, 15.488,
                'Updated equivalent management commission based on Airbnb''s 16% host service fee plus VAT and 4% ISR withholding.')
            SQL);
    }

    public function down(Schema $schema): void
    {
        $this->addSql("DELETE FROM booking_config WHERE config_code = 'client_1126'");
    }
}

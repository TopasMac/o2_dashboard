<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261210000600 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Store the shared cancellation commission decision for Financial Results.';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE all_bookings ADD cancellation_commission_checked TINYINT(1) DEFAULT 0 NOT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE all_bookings DROP cancellation_commission_checked');
    }
}

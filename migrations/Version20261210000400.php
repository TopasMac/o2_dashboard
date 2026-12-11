<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261210000400 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Freeze the current reconciliation charge on existing Done or Reported Playa and Tulum cleanings.';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE hk_cleanings ADD frozen_charge NUMERIC(12, 2) DEFAULT NULL');
        $this->addSql(<<<'SQL'
            UPDATE hk_cleanings h
            JOIN unit u ON u.id = h.unit_id
            LEFT JOIN all_bookings b ON b.id = h.booking_id
            SET h.frozen_charge = CASE
                WHEN h.cleaning_type = 'owner' AND LOWER(TRIM(b.guest_type)) = 'owner' AND h.bill_to = 'CLIENT'
                    THEN COALESCE(h.o2_collected_fee, 0)
                WHEN h.cleaning_type = 'checkout'
                    THEN COALESCE(b.cleaning_fee, h.o2_collected_fee, u.cleaning_fee, 0)
                ELSE COALESCE(h.o2_collected_fee, u.cleaning_fee, 0)
            END
            WHERE h.frozen_charge IS NULL
              AND COALESCE(NULLIF(u.city, ''), h.city) IN ('Playa del Carmen', 'Tulum')
              AND h.status <> 'cancelled' AND (h.status = 'done' OR h.report_status = 'reported')
            SQL);
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException('Retain historical charge snapshots when rolling back application code.');
    }
}

<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261210000500 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Snapshot the normal rate for cleanings whose Charged amount has already been frozen.';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE hk_cleanings ADD frozen_expected_cost NUMERIC(10, 2) DEFAULT NULL');
        $this->addSql(<<<'SQL'
            UPDATE hk_cleanings h
            JOIN unit u ON u.id = h.unit_id
            SET h.frozen_expected_cost = CASE WHEN u.status = 'Active' THEN (
                SELECT r.amount FROM hk_unit_cleaning_rate r
                WHERE r.unit_id = u.id
                  AND (r.effective_from IS NULL OR r.effective_from <= DATE_FORMAT(h.checkout_date, '%Y-%m-01'))
                  AND (r.effective_to IS NULL OR r.effective_to >= DATE_FORMAT(h.checkout_date, '%Y-%m-01'))
                ORDER BY r.effective_from DESC, r.id DESC LIMIT 1
            ) END
            WHERE h.frozen_charge IS NOT NULL
            SQL);
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException('Retain historical charge snapshots when rolling back application code.');
    }
}

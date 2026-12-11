<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261210000300 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Allow full HK descriptions and normalize expenses already linked to an HK transaction.';
    }

    public function up(Schema $schema): void
    {
        $this->abortIf(1 !== (int) $this->connection->fetchOne("SELECT COUNT(*) FROM transaction_category WHERE name = 'Servicios Externos' AND allow_o2 = 1 AND type IN ('Both', 'Gasto')"), 'Configure the Servicios Externos expense category before migrating.');
        $this->addSql('ALTER TABLE o2transactions MODIFY description LONGTEXT DEFAULT NULL');
        $this->addSql("UPDATE o2transactions o
            JOIN hktransactions h ON h.owners2_expense_id = o.id
            JOIN transaction_category c ON c.id = h.category_id
            JOIN transaction_category ext ON ext.name = 'Servicios Externos' AND ext.allow_o2 = 1 AND ext.type IN ('Both', 'Gasto')
            SET o.category_id = ext.id, o.description = CONCAT_WS(' · ', c.name, NULLIF(TRIM(h.description), ''))");
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException('Retain full-length linked expense descriptions on rollback.');
    }
}

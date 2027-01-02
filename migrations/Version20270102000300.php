<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270102000300 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Separate whole-set and individual current and fallback amenity prices';
    }

    public function isTransactional(): bool { return false; }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE unit_amenity_cost
            DROP INDEX active_item, DROP INDEX uniq_amenity_second_item,
            ADD UNIQUE KEY active_item (active_item, unit),
            ADD UNIQUE KEY uniq_amenity_second_item (second_item, unit)');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((bool) $this->connection->fetchOne(
            'SELECT 1 FROM unit_amenity_cost GROUP BY item_id HAVING SUM(active)>1 OR SUM(second_option)>1 LIMIT 1'
        ), 'Resolve simultaneous individual and set prices before reverting.');
        $this->addSql('ALTER TABLE unit_amenity_cost
            DROP INDEX active_item, DROP INDEX uniq_amenity_second_item,
            ADD UNIQUE KEY active_item (active_item),
            ADD UNIQUE KEY uniq_amenity_second_item (second_item)');
    }
}

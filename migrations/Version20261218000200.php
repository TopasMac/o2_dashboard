<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261218000200 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Allow published Airbnb ratings to retain unknown arrival or departure dates';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql("ALTER TABLE reviews_airbnb_rating
            MODIFY check_in DATE DEFAULT NULL COMMENT '(DC2Type:date_immutable)',
            MODIFY check_out DATE DEFAULT NULL COMMENT '(DC2Type:date_immutable)'");
    }

    public function down(Schema $schema): void
    {
        $this->abortIf((bool) $this->connection->fetchOne(
            'SELECT EXISTS(SELECT 1 FROM reviews_airbnb_rating WHERE check_in IS NULL OR check_out IS NULL)'
        ), 'Cannot restore required stay dates while any dates are unknown.');
        $this->addSql("ALTER TABLE reviews_airbnb_rating
            MODIFY check_in DATE NOT NULL COMMENT '(DC2Type:date_immutable)',
            MODIFY check_out DATE NOT NULL COMMENT '(DC2Type:date_immutable)'");
    }
}

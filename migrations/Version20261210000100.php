<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261210000100 extends AbstractMigration
{
    public function getDescription(): string { return 'Store shuttle allocations independently of optional O2 margin postings.'; }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE shuttle_allocation (
            id INT AUTO_INCREMENT PRIMARY KEY, job_id INT NOT NULL, request_key VARCHAR(36) NOT NULL,
            posting_id INT DEFAULT NULL, first_document_id INT DEFAULT NULL, second_document_id INT DEFAULT NULL,
            date DATE NOT NULL, target VARCHAR(32) NOT NULL, cost_centre VARCHAR(32) NOT NULL,
            description VARCHAR(255) NOT NULL, notes LONGTEXT DEFAULT NULL,
            paid DECIMAL(10,2) NOT NULL, charged DECIMAL(10,2) NOT NULL,
            UNIQUE KEY uniq_shuttle_request (job_id, request_key), UNIQUE KEY uniq_shuttle_posting (posting_id),
            FOREIGN KEY (job_id) REFERENCES service_job (id),
            FOREIGN KEY (posting_id) REFERENCES o2transactions (id),
            FOREIGN KEY (first_document_id) REFERENCES unit_document (id),
            FOREIGN KEY (second_document_id) REFERENCES unit_document (id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(true, 'Keep shuttle allocation history on application rollback.');
    }
}

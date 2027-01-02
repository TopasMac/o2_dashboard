<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20270101000300 extends AbstractMigration
{
    private const INSERTS = [
        'unit_amenity_group' => 'INSERT INTO unit_amenity_group (id, en, es, active, revision, settings)
            VALUES (:id, :en, :es, :active, :revision, :settings)',
        'unit_amenity_catalog' => 'INSERT INTO unit_amenity_catalog
            (id, kind, en, es, category_id, active, revision, settings, group_id)
            VALUES (:id, :kind, :en, :es, :category_id, :active, :revision, :settings, :group_id)',
    ];

    public function getDescription(): string
    {
        return 'Initialize bilingual unit amenities, categories and alternative groups with their reviewed minimums';
    }

    public function up(Schema $schema): void
    {
        $json = file_get_contents(__DIR__.'/data/Version20270101000300.json');
        $this->abortIf($json === false || hash('sha256', $json) !== 'd412fd90da5afaf311b98ab8761e2c3194b68a10b6ddaf0da628dc3b14173435',
            'Missing or changed initial amenity catalog.');
        $snapshot = json_decode($json, true, 512, JSON_THROW_ON_ERROR);

        // During a combined dry run the two preceding DDL migrations have not executed yet.
        $manager = $this->connection->createSchemaManager();
        $existing = [];
        foreach (self::INSERTS as $table => $sql) {
            $existing[$table] = $manager->tablesExist([$table])
                ? $this->connection->fetchAllAssociative("SELECT * FROM $table ORDER BY id")
                : [];
            foreach ($existing[$table] as $index => $row) {
                if ($row['settings'] !== null) {
                    $existing[$table][$index]['settings'] = json_decode($row['settings'], true, 512, JSON_THROW_ON_ERROR);
                }
            }
        }
        // The development catalog may already be populated. Never merge or overwrite edits.
        if ($existing === $snapshot) {
            return;
        }
        $this->abortIf((bool) array_filter($existing), 'Existing amenity records differ from the snapshot. Review before proceeding.');

        // Groups first. In the frozen catalog each category precedes its items in ID order.
        foreach (self::INSERTS as $table => $sql) {
            foreach ($snapshot[$table] as $row) {
                if ($row['settings'] !== null) {
                    $row['settings'] = json_encode($row['settings'], JSON_THROW_ON_ERROR);
                }
                $this->addSql($sql, $row);
            }
        }
    }

    public function down(Schema $schema): void
    {
        $this->throwIrreversibleMigrationException('Preserve catalog IDs and subsequent administrator edits.');
    }
}

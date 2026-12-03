<?php

declare(strict_types=1);

namespace DoctrineMigrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/** Only the three explicitly requested configuration changes; no job or credential data. */
final class Version20261202000300 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Link Rosario and Jovita to their existing provider records and exclude unit 51 from Rosario cleanings only';
    }

    public function up(Schema $schema): void
    {
        $unit = $this->connection->fetchAssociative('SELECT id, unit_name, city FROM unit WHERE id = 51');
        $this->abortIf(!$unit || $unit['unit_name'] !== 'Mayakoba_102C' || $unit['city'] !== 'Playa del Carmen',
            'Unit 51 must be verified as Mayakoba_102C in Playa del Carmen before applying this configuration.');

        // During a full release dry-run, the preceding ADD COLUMN is only queued.
        $hasLinkColumn = isset($this->connection->createSchemaManager()->listTableColumns('service_providers')['employee_id']);
        $pairs = [];
        foreach ([['Rosario', 'Playa del Carmen', 'Playa'], ['Jovita', 'Tulum', 'Tulum']] as [$name, $city, $area]) {
            $employees = $this->connection->fetchAllAssociative(
                "SELECT id FROM employee WHERE (LOWER(TRIM(name)) = :name OR LOWER(TRIM(short_name)) = :name) AND LOWER(TRIM(division)) = 'housekeepers' AND LOWER(TRIM(area)) = 'cleaner' AND city = :city",
                ['name' => strtolower($name), 'city' => $city],
            );
            $this->abortIf(count($employees) !== 1, "Expected exactly one verified {$name} Cleaner employee in {$city}; no configuration written.");
            $providers = $this->connection->fetchAllAssociative(
                "SELECT id, ".($hasLinkColumn ? 'employee_id' : 'NULL AS employee_id')." FROM service_providers WHERE LOWER(TRIM(name)) = :name AND area IN (:area, 'Both') AND is_active = 1",
                ['name' => strtolower($name), 'area' => $area],
            );
            $this->abortIf(count($providers) !== 1, "Expected exactly one active {$name} provider covering {$city}; no configuration written.");
            $employeeId = (int) $employees[0]['id'];
            $provider = $providers[0];
            $providerId = (int) $provider['id'];
            $this->abortIf($provider['employee_id'] !== null && (int) $provider['employee_id'] !== $employeeId,
                "{$name} provider is already linked to a different employee; no configuration written.");
            $otherProvider = $hasLinkColumn ? $this->connection->fetchOne('SELECT id FROM service_providers WHERE employee_id = :employee AND id <> :provider',
                ['employee' => $employeeId, 'provider' => $providerId]) : false;
            $this->abortIf($otherProvider !== false, "{$name} employee is already linked to another provider; no configuration written.");
            $pairs[$name] = ['employee' => $employeeId, 'provider' => $providerId];
        }

        // Queue writes only after every identity and conflict check succeeds.
        // IDs are resolved in the target database; local employee/provider IDs are never assumed.
        foreach ($pairs as $pair) {
            $this->addSql('UPDATE service_providers SET employee_id = :employee WHERE id = :provider AND employee_id IS NULL', $pair);
        }
        $this->addSql('INSERT INTO employee_cleaning_unit_exclusion (employee_id, unit_id) SELECT :employee, 51 WHERE NOT EXISTS (SELECT 1 FROM employee_cleaning_unit_exclusion WHERE employee_id = :employee AND unit_id = 51)',
            ['employee' => $pairs['Rosario']['employee']]);
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(true, 'Forward-only: retain the requested provider links and cleaning exclusion on application rollback.');
    }
}

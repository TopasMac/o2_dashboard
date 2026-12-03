<?php

namespace App\Tests\Service;

use App\Entity\Employee;
use App\Controller\Api\ServiceProviderReadController;
use App\Entity\ServiceProvider;
use Doctrine\DBAL\DriverManager;
use Doctrine\DBAL\Exception\ForeignKeyConstraintViolationException;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Doctrine\DBAL\Schema\Schema;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

final class ServiceProviderEmployeeLinkTest extends TestCase
{
    public function testProviderLinkIsOptionalAndDoesNotReplaceProviderDetails(): void
    {
        $provider = (new ServiceProvider())->setName('Synthetic provider')->setProviderId('SP-TEST');
        self::assertNull($provider->getEmployee());
        $employee = (new Employee())->setName('Synthetic employee');
        $provider->setEmployee($employee);
        self::assertSame($employee, $provider->getEmployee());
        self::assertSame('Synthetic provider', $provider->getName());
        self::assertSame('SP-TEST', $provider->getProviderId());
        $provider->setEmployee(null);
        self::assertNull($provider->getEmployee());
    }

    public function testDirectoryExposesOnlyTheLinkedEmployeeId(): void
    {
        $provider = new ServiceProvider();
        self::assertNull(ServiceProviderReadController::summary($provider)['employee_id']);
        $employee = (new Employee())->setName('Private employee name')->setEmail('private@example.test');
        (new \ReflectionProperty(Employee::class, 'id'))->setValue($employee, 8);
        $provider->setEmployee($employee);
        $summary = ServiceProviderReadController::summary($provider);
        self::assertSame(8, $summary['employee_id']);
        self::assertArrayNotHasKey('employee', $summary);
        self::assertNotContains('private@example.test', $summary);
    }

    public function testMigrationPreservesAssignmentsAndEnforcesUniqueValidEmployees(): void
    {
        $port = getenv('PROVIDER_LINK_DISPOSABLE_MYSQL_PORT');
        if (!$port) self::markTestSkipped('Requires an empty disposable MySQL container.');
        self::assertNotContains((string) $port, ['3306', '3307', '3308']);
        $db = DriverManager::getConnection(['driver' => 'pdo_mysql', 'host' => '127.0.0.1', 'port' => (int) $port, 'dbname' => 'owners2_dev', 'user' => 'root', 'password' => '']);
        self::assertSame([], $db->createSchemaManager()->listTableNames());
        $db->executeStatement('CREATE TABLE employee (id INT PRIMARY KEY) ENGINE=InnoDB');
        $db->executeStatement('CREATE TABLE service_providers (id INT PRIMARY KEY, name VARCHAR(120) NOT NULL) ENGINE=InnoDB');
        $db->executeStatement('CREATE TABLE service_job (id INT PRIMARY KEY, provider_id INT, FOREIGN KEY (provider_id) REFERENCES service_providers(id)) ENGINE=InnoDB');
        $db->insert('employee', ['id' => 1]);
        foreach ([1, 2, 3] as $id) $db->insert('service_providers', ['id' => $id, 'name' => 'Synthetic '.$id]);
        $db->insert('service_job', ['id' => 1, 'provider_id' => 1]);

        require_once dirname(__DIR__, 2).'/migrations/Version20261202000000.php';
        $migration = new \DoctrineMigrations\Version20261202000000($db, new NullLogger());
        $migration->up(new Schema());
        foreach ($migration->getSql() as $query) $db->executeStatement($query->getStatement());
        self::assertSame(3, (int) $db->fetchOne('SELECT COUNT(*) FROM service_providers WHERE employee_id IS NULL'));
        $db->update('service_providers', ['employee_id' => 1], ['id' => 1]);
        self::assertSame(1, (int) $db->fetchOne('SELECT provider_id FROM service_job WHERE id = 1'));
        self::assertSame('Synthetic 1', $db->fetchOne('SELECT name FROM service_providers WHERE employee_id = 1'));
        try {
            $db->update('service_providers', ['employee_id' => 1], ['id' => 2]);
            self::fail('An employee cannot have two provider records.');
        } catch (UniqueConstraintViolationException) {
            self::assertTrue(true);
        }
        try {
            $db->update('service_providers', ['employee_id' => 999], ['id' => 2]);
            self::fail('A link must reference an existing employee.');
        } catch (ForeignKeyConstraintViolationException) {
            self::assertTrue(true);
        }
        try {
            // Only synthetic test data, inside the separately created disposable container.
            $db->delete('employee', ['id' => 1]);
            self::fail('Deleting a linked employee must not silently remove the link.');
        } catch (ForeignKeyConstraintViolationException) {
            self::assertTrue(true);
        }
        self::assertSame(2, (int) $db->fetchOne('SELECT COUNT(*) FROM service_providers WHERE employee_id IS NULL'));
    }
}

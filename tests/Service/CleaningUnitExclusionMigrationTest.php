<?php
namespace App\Tests\Service;

use Doctrine\DBAL\DriverManager;
use Doctrine\DBAL\Exception\ForeignKeyConstraintViolationException;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Doctrine\DBAL\Schema\Schema;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

final class CleaningUnitExclusionMigrationTest extends TestCase
{
    public function testExclusionsAreUniqueAndReferenceExistingEmployeeAndUnit(): void
    {
        $port = getenv('CLEANING_EXCLUSION_DISPOSABLE_MYSQL_PORT');
        if (!$port) self::markTestSkipped('Requires an empty disposable MySQL container.');
        self::assertNotContains((string) $port, ['3306', '3307', '3308']);
        $db = DriverManager::getConnection(['driver'=>'pdo_mysql','host'=>'127.0.0.1','port'=>(int)$port,'dbname'=>'owners2_dev','user'=>'root','password'=>'']);
        self::assertSame([], $db->createSchemaManager()->listTableNames());
        $db->executeStatement('CREATE TABLE employee (id INT PRIMARY KEY) ENGINE=InnoDB');
        $db->executeStatement('CREATE TABLE unit (id INT PRIMARY KEY) ENGINE=InnoDB');
        $db->insert('employee',['id'=>8]);$db->insert('unit',['id'=>51]);
        require_once dirname(__DIR__,2).'/migrations/Version20261202000200.php';
        $migration = new \DoctrineMigrations\Version20261202000200($db,new NullLogger());
        $migration->up(new Schema());
        foreach($migration->getSql() as $query)$db->executeStatement($query->getStatement());
        self::assertSame(0,(int)$db->fetchOne('SELECT COUNT(*) FROM employee_cleaning_unit_exclusion'));
        $db->insert('employee_cleaning_unit_exclusion',['employee_id'=>8,'unit_id'=>51]);
        try {$db->insert('employee_cleaning_unit_exclusion',['employee_id'=>8,'unit_id'=>51]);self::fail('Duplicate exclusion');}
        catch(UniqueConstraintViolationException){self::assertTrue(true);}
        foreach([[9,51],[8,52]] as [$employee,$unit]) {
            try {$db->insert('employee_cleaning_unit_exclusion',['employee_id'=>$employee,'unit_id'=>$unit]);self::fail('Invalid foreign key');}
            catch(ForeignKeyConstraintViolationException){self::assertTrue(true);}
        }
        self::assertSame(1,(int)$db->fetchOne('SELECT COUNT(*) FROM employee'));
        self::assertSame(1,(int)$db->fetchOne('SELECT COUNT(*) FROM unit'));
    }
}

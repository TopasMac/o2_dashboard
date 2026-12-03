<?php
namespace App\Tests\Service;

use Doctrine\DBAL\DriverManager;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\Exception\AbortMigration;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

final class TulumHkConfigurationMigrationTest extends TestCase
{
    public function testReleaseMigrationsCarryOnlyTheRequestedConfigurationAndRejectConflicts(): void
    {
        $port=getenv('TULUM_HK_DISPOSABLE_MYSQL_PORT');
        if(!$port)self::markTestSkipped('Requires an empty disposable MySQL container.');
        self::assertNotContains((string)$port,['3306','3307','3308']);
        $db=DriverManager::getConnection(['driver'=>'pdo_mysql','host'=>'127.0.0.1','port'=>(int)$port,'dbname'=>'owners2_dev','user'=>'root','password'=>'']);
        self::assertSame([],$db->createSchemaManager()->listTableNames());
        foreach([
            'CREATE TABLE user (id INT PRIMARY KEY) ENGINE=InnoDB',
            'CREATE TABLE employee (id INT PRIMARY KEY, name VARCHAR(100), short_name VARCHAR(50), division VARCHAR(30), area VARCHAR(30), city VARCHAR(50)) ENGINE=InnoDB',
            'CREATE TABLE unit (id INT PRIMARY KEY, unit_name VARCHAR(100), city VARCHAR(50)) ENGINE=InnoDB',
            'CREATE TABLE service_providers (id INT PRIMARY KEY, name VARCHAR(120), area VARCHAR(10), is_active TINYINT(1)) ENGINE=InnoDB',
            'CREATE TABLE service_job (id INT PRIMARY KEY, provider_id INT, description VARCHAR(255), status VARCHAR(16), notes LONGTEXT, FOREIGN KEY(provider_id) REFERENCES service_providers(id)) ENGINE=InnoDB',
        ] as $sql)$db->executeStatement($sql);
        foreach([[81,'Rosario','Playa del Carmen'],[44,'Jovita','Tulum'],[99,'Other','Tulum']] as [$id,$name,$city])$db->insert('employee',['id'=>$id,'name'=>$name,'short_name'=>$name,'division'=>'Housekeepers','area'=>'Cleaner','city'=>$city]);
        $db->insert('unit',['id'=>51,'unit_name'=>'Mayakoba_102C','city'=>'Playa del Carmen']);
        foreach([[303,'Rosario','Playa'],[404,'Jovita','Tulum']] as [$id,$name,$area])$db->insert('service_providers',['id'=>$id,'name'=>$name,'area'=>$area,'is_active'=>1]);
        $db->insert('service_job',['id'=>9,'provider_id'=>303,'description'=>'Existing assigned job','status'=>'done','notes'=>'Keep original']);
        require_once dirname(__DIR__,2).'/migrations/Version20261202000300.php';
        $preview=new \DoctrineMigrations\Version20261202000300($db,new NullLogger());$preview->up(new Schema());
        self::assertCount(3,$preview->getSql(),'Full-release dry-run can preview data SQL before new schema is physically applied.');
        foreach(['20261202000000','20261202000100','20261202000200'] as $version){
            require_once dirname(__DIR__,2).'/migrations/Version'.$version.'.php';
            $class='DoctrineMigrations\\Version'.$version;$migration=new $class($db,new NullLogger());$migration->up(new Schema());
            foreach($migration->getSql() as $query)$db->executeStatement($query->getStatement(),$query->getParameters(),$query->getTypes());
        }
        require_once dirname(__DIR__,2).'/migrations/Version20261202000300.php';
        $before=$db->fetchAllAssociative('SELECT * FROM service_job');
        for($attempt=0;$attempt<2;$attempt++){
            $migration=new \DoctrineMigrations\Version20261202000300($db,new NullLogger());$migration->up(new Schema());
            self::assertCount(3,$migration->getSql());
            foreach($migration->getSql() as $query)$db->executeStatement($query->getStatement(),$query->getParameters(),$query->getTypes());
            self::assertSame(81,(int)$db->fetchOne('SELECT employee_id FROM service_providers WHERE id=303'));
            self::assertSame(44,(int)$db->fetchOne('SELECT employee_id FROM service_providers WHERE id=404'));
            self::assertSame([['employee_id'=>81,'unit_id'=>51]],$db->fetchAllAssociative('SELECT * FROM employee_cleaning_unit_exclusion'));
            self::assertSame($before,$db->fetchAllAssociative('SELECT * FROM service_job'),'Never copy, create or modify job records.');
        }
        foreach([
            "UPDATE service_providers SET employee_id=99 WHERE id=404",
            "UPDATE unit SET unit_name='Different unit' WHERE id=51",
            "UPDATE employee SET short_name='Rosario', name='Rosario', city='Playa del Carmen' WHERE id=99",
            "UPDATE service_providers SET is_active=0 WHERE id=303",
        ] as $conflict){
            $db->beginTransaction();
            try{
                $db->executeStatement($conflict);
                $migration=new \DoctrineMigrations\Version20261202000300($db,new NullLogger());
                try{$migration->up(new Schema());self::fail('Must stop for conflicting or ambiguous identities.');}
                catch(AbortMigration){self::assertSame([],$migration->getSql(),'No write queued before all checks pass.');}
            }finally{$db->rollBack();}
        }
    }
}

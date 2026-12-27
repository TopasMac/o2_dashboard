<?php

declare(strict_types=1);

use App\Service\PropertyConfiguration\{ConfigurationStore,ExistingProperties,LocalConfiguration};
use App\Service\Storage\{MediaRecovery,PropertyPackage};
use Doctrine\DBAL\DriverManager;
use Symfony\Component\Dotenv\Dotenv;

if (PHP_SAPI !== 'cli') exit(1);
require dirname(__DIR__).'/vendor/autoload.php';
require __DIR__.'/property_migration_review.php';
umask(0077);
$root = dirname(__DIR__);
(new Dotenv())->bootEnv($root.'/.env');
$url = parse_url($_SERVER['DATABASE_URL']);
if ([$_SERVER['APP_ENV'],$_SERVER['OWNERS2_EXTERNAL_WRITES_ENABLED'],$url['host'],$url['port'],$url['path']]
    !==['dev','0','127.0.0.1',3308,'/owners2_dev']) throw new LogicException('Expected local development settings.');
$kernel = new App\Kernel('dev',true);
$kernel->boot();
$db = $kernel->getContainer()->get('doctrine')->getConnection();
(new LocalConfiguration($db,new ConfigurationStore($db)))->checkTarget();
$db->executeStatement('SET SESSION TRANSACTION READ ONLY');
$source = $root.'/var/private/property-photos/library.sqlite';
if (!is_file($source) || is_link($source)) throw new LogicException('Missing original pilot.');
$local = DriverManager::getConnection(['driver'=>'pdo_sqlite','path'=>$source,'driverOptions'=>[PDO::SQLITE_ATTR_OPEN_FLAGS=>PDO::SQLITE_OPEN_READONLY]]);
$local->executeStatement('PRAGMA query_only=ON');
$dir = $root.'/var/private/property-release-'.bin2hex(random_bytes(6));
if (!mkdir($dir,0700)) throw new RuntimeException('Cannot create private folder.');
$db->transactional(function () use ($db,$dir,$local) {
    $health = MediaRecovery::report($db);
    if (array_sum(array_diff_key($health,['assets'=>1,'variants'=>1]))) throw new LogicException('Reconcile the recovery queues before export.');
    $package = PropertyPackage::prepare($db,$local,$dir.'/pilot.zip');
    $preview = (new ExistingProperties($db))->run();
    $sha256 = hash_file('sha256',$dir.'/pilot.zip');
    $units = $db->fetchAllAssociative('SELECT id,condo_id,status,date_ended,type,baths,pax,beds,bed_config FROM unit ORDER BY id');
    $condos = $db->fetchFirstColumn('SELECT id FROM condo ORDER BY id');
    if ($db->fetchOne('SELECT COUNT(*) FROM unit_layout')!==1 || $db->fetchOne('SELECT COUNT(*) FROM condo_configuration')!==1) {
        throw new LogicException('Review additional saved configurations before rehearsing.');
    }
    $report = ['sha256'=>$sha256,'manifest'=>$package->digest,'unit_rows'=>count($units),'condo_rows'=>count($condos),
        'pilot_photos'=>count($package->data['assets']),'variants'=>count($package->data['variants']),
        'descriptions'=>count($package->data['descriptions']),'channels'=>count($package->data['channels']),
        'recommendations'=>count(array_filter(array_column($package->data['assets'],'recommendation'))),'preview'=>$preview];
    foreach (['review'=>$report,'fixture'=>compact('units','condos','preview','sha256')] as $name=>$data) {
        if (!file_put_contents("$dir/$name.json",json_encode($data,JSON_THROW_ON_ERROR|JSON_PRETTY_PRINT))) throw new RuntimeException('Cannot write private report.');
    }
    writePropertyReview($dir,$units,$db->fetchAllKeyValue('SELECT id,unit_name FROM unit'),$preview);
    echo $dir.PHP_EOL.$sha256.PHP_EOL;
});

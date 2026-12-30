<?php

declare(strict_types=1);

namespace App\Service\Storage;

use App\Service\PropertyConfiguration\{ConfigurationStore,DashboardConfiguration};
use App\Service\PropertyPhotos\{CondoAmenities,CondoMap};
use Doctrine\DBAL\{Connection,DriverManager};
use Symfony\Component\DependencyInjection\Attribute\Exclude;

/** Request-local editing tables. Only the primary connection can commit business data. */
#[Exclude]
final class MysqlWorkspace
{
    public function __construct(private readonly Connection $primary, private readonly PrivateObjects $objects, private readonly ?array $owner = null) {}

    public function open(): Connection
    {
        $params = $this->primary->getParams();
        if (($params['driver'] ?? '') !== 'pdo_mysql') throw new \LogicException('MySQL workspace required.');
        unset($params['pdo'],$params['wrapperClass'],$params['replica'],$params['primary']);
        $params['driverOptions'][\PDO::ATTR_PERSISTENT] = false;
        $cache = DriverManager::getConnection($params);
        $cache->setNestTransactionsWithSavepoints(true);
        if ($cache->fetchOne('SELECT DATABASE()') !== $this->primary->fetchOne('SELECT DATABASE()')
            || $cache->fetchOne('SELECT CONNECTION_ID()') === $this->primary->fetchOne('SELECT CONNECTION_ID()')) {
            throw new \LogicException('Expected a separate workspace connection.');
        }
        foreach (self::TABLES as $name=>$columns) {
            $cache->executeStatement("CREATE TEMPORARY TABLE $name ($columns) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin");
        }
        return $cache;
    }

    public function configuration(): DashboardConfiguration
    {
        return new DashboardConfiguration($this->primary,new ConfigurationStore($this->primary));
    }

    public function media(): DashboardMedia
    {
        return new DashboardMedia($this->primary,$this->objects,true);
    }

    public function load(PrivateFiles $files, DashboardMedia $media): void
    {
        $db = $files->db;
        $store = new ConfigurationStore($this->primary);
        $this->primary->transactional(function () use ($db,$store,$media) {
            $units = $condos = null;
            if ($this->owner) {
                [$type,$owner] = $this->owner;
                if ($type === 'unit') {
                    $units = [$owner];
                    $condos = [(int)$this->primary->fetchOne('SELECT condo_id FROM unit WHERE id=?',[$owner])];
                } else {
                    $condos = [$owner];
                    $units = array_map('intval',$this->primary->fetchFirstColumn('SELECT id FROM unit WHERE condo_id=?',[$owner]));
                }
                $media->scope($units,$condos);
            }
            $db->executeStatement("INSERT INTO room_type (code,name,repeatable,sleep) VALUES
                ('bedroom','Bedroom',1,1),('bathroom','Bathroom',1,0),('half_bath','Half Bathroom',1,0),
                ('studio','Sleeping Area',0,1),('living','Living Room',1,1),('dining','Dining Room',1,0),
                ('kitchen','Kitchen',0,0),('kitchenette','Kitchenette',0,0),('balcony','Balcony',1,0),
                ('terrace','Terrace',1,0),('patio','Patio',0,0),('rooftop','Rooftop',1,0),('laundry','Laundry Room',1,0),
                ('pool','Private Pool',1,0),('entrance','Entrance',0,0),('other','Other',1,1),
                ('office','Office',0,0),('office_area','Office area',0,0),('dining_area','Dining area',0,0),('jacuzzi','Jacuzzi',0,0)");
            $names = $db->fetchAllKeyValue('SELECT code,name FROM room_type');
            foreach ($units ?? $this->primary->fetchFirstColumn("SELECT unit_id FROM unit_layout") as $unit) {
                $view = $store->unit($unit);
                if (!$view) continue;
                $db->insert('room_plan',['unit_id'=>$unit,'revision'=>$view['revision']]);
                $db->insert('unit_configuration',['unit_id'=>$unit,'layout'=>json_encode($view['layout'],JSON_THROW_ON_ERROR)]);
                $pos = 0;
                foreach ($view['rooms'] as $key=>$id) {
                    [$type,$number] = explode(':',$key);
                    $label = $names[$type].($type==='bedroom' || isset($view['rooms'][$type.':2']) ? ' '.$number : '');
                    $db->insert('unit_room',['id'=>$id,'unit_id'=>$unit,'type'=>$type,'sequence'=>$number,
                        'position'=>$pos++,'display_name'=>$label,'custom_name'=>'','active'=>1,'is_primary'=>(int)($key==='bedroom:1')]);
                    foreach ($view['beds'][$key] ?? [] as $bed=>$qty) {
                        $db->insert('room_bed',['room_id'=>$id,'type'=>$bed,'quantity'=>$qty]);
                    }
                }
            }
            foreach ($condos ?? $this->primary->fetchFirstColumn('SELECT condo_id FROM condo_configuration') as $id) {
                $profile = $store->condo($id);
                if (!$profile) continue;
                $settings = CondoAmenities::withNotes($profile['amenities'],$profile['amenityNotes']);
                $db->insert('condo_amenities',['condo_id'=>$id,'revision'=>$profile['revision'],'settings'=>json_encode($settings,JSON_THROW_ON_ERROR)]);
                if ($pin = $profile['coordinates']) CondoMap::save($db,$id,['latitude'=>$pin[0],'longitude'=>$pin[1]]);
            }
            $media->refresh($db);
        });
    }

    private const TABLES = [
        'room_type'=>'rowid INT AUTO_INCREMENT PRIMARY KEY,code VARCHAR(32) UNIQUE,name VARCHAR(100),repeatable INT,sleep INT',
        'room_plan'=>'unit_id INT PRIMARY KEY,revision INT',
        'unit_configuration'=>'unit_id INT PRIMARY KEY,layout TEXT',
        'unit_room'=>'id INT AUTO_INCREMENT PRIMARY KEY,unit_id INT,type VARCHAR(32),sequence INT,position INT,custom_name TEXT,display_name TEXT,is_primary INT,active INT,INDEX(unit_id)',
        'room_bed'=>'rowid INT AUTO_INCREMENT PRIMARY KEY,room_id INT,type VARCHAR(32),quantity INT,UNIQUE(room_id,type)',
        'condo_amenities'=>'condo_id INT PRIMARY KEY,revision INT,settings TEXT',
        'condo_locations'=>'condo_id INT PRIMARY KEY,latitude DOUBLE,longitude DOUBLE',
        'media_cursor'=>'generation CHAR(32) PRIMARY KEY,revision BIGINT',
        'files'=>'id CHAR(32) PRIMARY KEY,purpose VARCHAR(64),creator INT,created DATETIME DEFAULT CURRENT_TIMESTAMP',
        'objects'=>'file_id CHAR(32),variant VARCHAR(16),mime VARCHAR(32),checksum CHAR(64),size INT,width INT,height INT,bytes LONGBLOB,PRIMARY KEY(file_id,variant)',
        'photos'=>"id CHAR(32) PRIMARY KEY,owner_type VARCHAR(8),owner_id INT,position INT,cover INT DEFAULT 0,archived INT DEFAULT 0,division VARCHAR(100) DEFAULT '',caption VARCHAR(1000) DEFAULT '',alt VARCHAR(500) DEFAULT '',labels VARCHAR(100) DEFAULT '[]',INDEX(owner_type,owner_id)",
        'file_events'=>'rowid BIGINT AUTO_INCREMENT PRIMARY KEY,file_id CHAR(32),actor INT,action VARCHAR(255),created DATETIME DEFAULT CURRENT_TIMESTAMP',
        'picture_channels'=>'unit_id INT,channel VARCHAR(16),file_id CHAR(32),position INT,main INT DEFAULT 0,PRIMARY KEY(unit_id,channel,file_id)',
        'photo_room'=>'photo_id CHAR(32) PRIMARY KEY,room_id INT,INDEX(room_id)',
        'photo_upload_names'=>'photo_id CHAR(32) PRIMARY KEY,filename TEXT',
        'photo_adjustments'=>'photo_id CHAR(32) PRIMARY KEY,settings TEXT',
        'photo_translations'=>'photo_id CHAR(32) PRIMARY KEY,caption_es TEXT,alt_es TEXT',
        'tour_photo'=>'photo_id CHAR(32) PRIMARY KEY,position INT,cover INT',
        'photo_guide'=>'photo_id CHAR(32) PRIMARY KEY,recommendation TEXT',
        'area_descriptions'=>'owner_type VARCHAR(8),owner_id INT,area_key VARCHAR(100),description TEXT,description_es TEXT,PRIMARY KEY(owner_type,owner_id,area_key)',
    ];
}

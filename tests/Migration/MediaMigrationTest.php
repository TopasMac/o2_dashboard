<?php

namespace App\Tests\Migration;

use App\Service\PropertyConfiguration\{ConfigurationStore, LocalConfiguration};
use App\Service\PropertyPhotos\{BackupArchive, CondoAmenities, Gallery, ImportBatches, ListingGuideProgress, PropertyBackup, RoomPlan, SharedGallery, UnitPictures};
use App\Service\Storage\MysqlWorkspace;
use Doctrine\ORM\{EntityManager, ORMSetup};
use App\Service\Storage\{MediaLibrary, PilotPhotoTransfer, PrivateDisk, PrivateFiles};
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\Exception\AbortMigration;
use DoctrineMigrations\{Version20261227000400, Version20261227000500};
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;
use Symfony\Component\HttpKernel\Exception\{ConflictHttpException, NotFoundHttpException};

final class MediaMigrationTest extends TestCase
{
    public function testFixtureContainsThreeVariantsForEachOwner(): void
    {
        $pilot = self::fixture();
        self::assertSame(2, $pilot->db->fetchOne('SELECT COUNT(*) FROM photos'));
        self::assertSame(6, $pilot->db->fetchOne('SELECT COUNT(*) FROM objects'));
    }

    private static function failingObjects(PrivateDisk $disk): \App\Service\Storage\PrivateObjects
    {
        return new class($disk) implements \App\Service\Storage\PrivateObjects {
            private int $puts = 0;
            public function __construct(private PrivateDisk $disk) {}
            public function put(string $key,string $bytes): void
            {
                if (++$this->puts === 2) throw new \RuntimeException('Interrupted');
                $this->disk->put($key,$bytes);
            }
            public function read(string $key,string $checksum): string { return $this->disk->read($key,$checksum); }
            public function remove(string $key,string $checksum): void { $this->disk->remove($key,$checksum); }
        };
    }

    private static function fixture(): PrivateFiles
    {
        $files = new PrivateFiles(':memory:');
        $plan = new RoomPlan($files);
        $source = ['type'=>'Studio','pax'=>2,'baths'=>1];
        $input = $plan->read(1, $source);
        $input['layout'] = $input['configuration']['layout'];
        $plan->save(1, $source, $input);
        CondoAmenities::save($files->db, 1, ['revision'=>0,'amenities'=>['gym'=>true]]);
        $gallery = new Gallery($files);
        ob_start();
        imagepng(imagecreatetruecolor(20, 16));
        $png = ob_get_clean();
        $room = $files->db->fetchOne("SELECT id FROM unit_room WHERE type='studio'");
        $unit = $gallery->upload('unit', 1, 1, $png, $room, 'test-image.png');
        $condo = $gallery->upload('condo', 1, 1, $png, null, 'test-image.png', 'Gym');
        foreach ([$unit,$condo] as $i=>$id) {
            $files->db->insert('picture_channels', ['unit_id'=>1,'channel'=>'Internal','file_id'=>$id,'position'=>$i,'main'=>1-$i]);
        }
        $gallery->saveArea('unit', 1, ['key'=>$room,'description'=>'Studio','descriptionEs'=>'Estudio']);
        return $files;
    }

    private static function dashboard(Connection $db, PrivateDisk $disk, int $unit, string $shared, bool $native = false): void
    {
        $store = new ConfigurationStore($db);
        foreach ([2,1] as $office) {
            $saved = $store->unit($unit);
            $saved['layout']['office'] = $office;
            $store->saveUnit($unit, $saved['revision'], $saved['layout'], $saved['beds']);
            if ($office === 2) $areaId = $store->unit($unit)['rooms']['office_area:1'];
        }
        self::assertSame($areaId, $store->unit($unit)['rooms']['office:1']);
        $bridge = new \App\Service\Storage\DashboardMedia($db, $disk);
        $config = new LocalConfiguration($db, new ConfigurationStore($db));
        $load = static function () use ($config,$bridge,$native,$db,$disk,$unit) {
            if ($native) {
                $workspace = new \App\Service\Storage\MysqlWorkspace($db, $disk, ['unit',$unit]);
                return new PrivateFiles(':memory:', workspace: $workspace);
            }
            $files = new PrivateFiles(':memory:', null, $bridge);
            $config->refresh($files);
            $bridge->refresh($files->db);
            return $files;
        };
        $files = $load();
        if ($native) {
            $plan = new RoomPlan($files);
            $input = $plan->read($unit,[]);
            $input['layout'] = $input['configuration']['layout'];
            $input['layout']['outdoor'] = 'balcony';
            $input['rooms'][] = ['type'=>'balcony','customName'=>'','beds'=>[]];
            $result = $files->configuration->saveUnit($files,$plan,$unit,[],$input);
            $files = $load();
            $saved = (new RoomPlan($files))->read($unit,[]);
            self::assertSame(array_column($result['rooms'],'id','type'),array_column($saved['rooms'],'id','type'));
            $profile = CondoAmenities::read($files->db,1);
            $files->configuration->saveCondo($files,1,['revision'=>$profile['revision'],'latitude'=>20.55,'longitude'=>-87.1],true);
            $files = $load();
            self::assertSame(20.55,\App\Service\PropertyPhotos\CondoMap::read($files->db,1)['latitude']);
            self::assertSame('Gym',(new Gallery($files))->photos('condo',1)[0]['division']);
        }
        $stale = $load();
        $gallery = new Gallery($files);
        self::assertNotEmpty($gallery->read('condo', 1, $shared, 'thumbnail')['bytes']);
        $room = $files->db->fetchOne("SELECT id FROM unit_room WHERE type='studio'");
        $gallery->saveArea('unit', $unit, ['key'=>$room,'description'=>$native ? 'Updated' : 'Changed','descriptionEs'=>'Estudio']);
        try {
            (new Gallery($stale))->saveArea('unit', $unit, ['key'=>$room,'description'=>'Old','descriptionEs'=>'']);
            self::fail('Stale media projection accepted.');
        } catch (ConflictHttpException) {}
        self::assertSame($native ? 'Updated' : 'Changed', (new Gallery($load()))->areas('unit', $unit)[0]['description']);
        ob_start();
        imagepng(imagecreatetruecolor(47, 22));
        $png = ob_get_clean();
        if ($native) {
            $tmp = tmpfile();
            $path = stream_get_meta_data($tmp)['uri'];
            $zip = new \ZipArchive();
            self::assertTrue($zip->open($path,\ZipArchive::OVERWRITE));
            $row = ['originalFilename'=>'new.png','enhanced'=>'enhanced/new.png','caption'=>'Room','captionEs'=>'Cuarto',
                'alt'=>'Studio','altEs'=>'Estudio','recommendation'=>['decision'=>'use','order'=>1,'reason'=>'Cover']];
            $zip->addFromString('metadata.json',json_encode(['version'=>2,'unit'=>'Suite','photos'=>[$row]]));
            $zip->addFromString('enhanced/new.png',$png);
            $zip->close();
            $package = new \App\Service\PropertyPhotos\PhotoPackage($files,$gallery);
            $send = static function ($input) use ($package,$path,$unit) {
                $stream = tmpfile();
                fwrite($stream,json_encode($input)."\n".file_get_contents($path));
                rewind($stream);
                return $package->process($stream,$unit,'Suite',1);
            };
            $preview = $send(['action'=>'preview']);
            self::assertSame(1,$send(['action'=>'import','digest'=>$preview['digest'],'selected'=>[$row+['roomId'=>$room]]])['imported']);
            $id = $files->db->fetchOne("SELECT id FROM photos WHERE caption='Room'");
        } else {
            $id = $gallery->upload('unit', $unit, 1, $png, $room, 'new.png');
        }
        self::assertSame(0, (int)$files->db->fetchOne('SELECT SUM(length(bytes)) FROM objects'));
        $files = $load();
        $gallery = new Gallery($files);
        self::assertSame($png, $gallery->read('unit', $unit, $id, 'original')['bytes']);
        $pictures = new \App\Service\PropertyPhotos\UnitPictures($files, $gallery);
        $view = $pictures->view($unit, 1);
        $pictures->update($unit, 1, 1, ['revision'=>$view['revision'],'action'=>'bulk','ids'=>[$id],'add'=>['Airbnb']]);
        $reloaded = $load();
        $again = new \App\Service\PropertyPhotos\UnitPictures($reloaded, new Gallery($reloaded));
        self::assertSame([$id,$shared], $again->view($unit, 1)['channels']['Airbnb']['order']);
        if ($native) {
            $view = $again->view($unit,1);
            $photos = array_column($view['active'],null,'id');
            self::assertSame('Cuarto',$photos[$id]['captionEs']);
            self::assertSame('use',$photos[$id]['recommendation']['decision']);
            $response = (new \App\Service\PropertyPhotos\ListingExport(new Gallery($reloaded)))
                ->download($view,['revision'=>$view['revision'],'ids'=>[$id,$shared]]);
            ob_start();
            $response->sendContent();
            $export = ob_get_clean();
            self::assertSame('PK',substr($export,0,2));
        }
        $gallery->change('unit', $unit, 1, $id, ['action'=>'archive']);
        self::assertCount(1, (new Gallery($load()))->photos('unit', $unit, true));
        $gallery->change('unit', $unit, 1, $id, ['action'=>'restore']);
        $gallery->change('unit', $unit, 1, $id, ['action'=>'delete']);
        self::assertCount(1, (new Gallery($load()))->photos('unit', $unit));
        self::assertSame(0, $db->fetchOne('SELECT COUNT(*) FROM media_cleanup'));
    }

    private static function recovery(Connection $db, PrivateDisk $disk, string $asset): void
    {
        $recovery = new \App\Service\Storage\MediaRecovery($db,$disk);
        self::assertSame(0,$recovery::report($db)['pending']);
        $key = bin2hex(random_bytes(16)).'-'.bin2hex(random_bytes(16)).'-preview';
        $hash = hash('sha256','interrupted');
        $recovery->stage($key,'interrupted',$hash);
        self::assertSame(1,$recovery::report($db)['pending']);
        try {
            (new \DoctrineMigrations\Version20261227000600($db,new NullLogger()))->down(new Schema());
            self::fail('Recovery journal rollback allowed with live jobs.');
        } catch (AbortMigration) {}
        self::assertSame(0,$recovery->retry(5)['recovered']);
        $db->executeStatement('UPDATE media_pending_upload SET retry_at=CURRENT_TIMESTAMP');
        self::assertSame(1,$recovery->retry(5)['recovered']);
        try {
            $disk->read($key,$hash);
            self::fail('Unreferenced object survived cleanup');
        } catch (\RuntimeException $e) {
            self::assertStringContainsString('Missing',$e->getMessage());
        }
        $row = $db->fetchAssociative('SELECT object_key,checksum FROM media_variant WHERE asset_id=? LIMIT 1',[$asset]);
        $db->insert('media_pending_upload',$row+['retry_at'=>'2001-01-01 00:00:00']);
        self::assertSame(1,$recovery->retry(5)['recovered']);
        $backup = $disk->read($row['object_key'],$row['checksum']);
        self::assertNotEmpty($backup);
        $disk->remove($row['object_key'],$row['checksum']);
        self::assertSame(1,$recovery->verify()['failed']);
        $disk->put($row['object_key'],$backup);
        self::assertSame($backup,$disk->read($row['object_key'],$row['checksum']));
        self::assertSame(0,$recovery->verify()['failed']);
        $db->update('media_variant',['checksum'=>str_repeat('0',64)],['object_key'=>$row['object_key']]);
        self::assertSame(1,$recovery->verify()['failed']);
        $db->update('media_variant',['checksum'=>$row['checksum']],['object_key'=>$row['object_key']]);
    }

    private static function backupRoundTrip(Connection $db, PrivateDisk $disk): void
    {
        $db->executeStatement('ALTER TABLE unit ADD type VARCHAR(30), ADD baths INT, ADD pax INT');
        $db->executeStatement('CREATE TABLE airbnb_listing_draft(scope_key VARCHAR(100) PRIMARY KEY, revision INT, payload TEXT)');
        $db->executeStatement('CREATE TABLE unit_listing_guide(unit_id INT PRIMARY KEY, checks_json TEXT)');
        $source = ['type'=>'1 Bdr','baths'=>1,'pax'=>2];
        $db->insert('unit', ['id'=>789]+$source);
        $archive = new BackupArchive(random_bytes(32), new ImportBatches());
        $em = new EntityManager($db, ORMSetup::createAttributeMetadataConfiguration([],true));
        $load = static function () use ($db,$disk,$archive,$em) {
            $files = new PrivateFiles(':memory:',workspace:new MysqlWorkspace($db,$disk,['unit',789]));
            $gallery = new Gallery($files);
            $shared = new SharedGallery($files,$gallery,new UnitPictures($files,$gallery),$em,new ListingGuideProgress($db));
            return [new PropertyBackup($files,$db,$archive,$shared,'test'),new RoomPlan($files),$gallery];
        };
        $restore = static function ($bytes) use ($load) {
            $header = ['number'=>1,'total'=>1];
            foreach (['preview','restore'] as $mode) {
                [$service] = $load();
                $stream = tmpfile();
                fwrite($stream,json_encode(['mode'=>$mode]+$header)."\n".$bytes);
                rewind($stream);
                $header += $service->upload($stream,'unit',789,null,1);
                fclose($stream);
            }
            return $header;
        };
        [$backup,$plan] = $load();
        $auto = stream_get_contents($backup->download('unit',789,null,'Example',[]));
        $input = $plan->read(789,$source);
        $store = new ConfigurationStore($db);
        self::assertSame(3,$restore($auto)['after']['Rooms']);
        self::assertNull($store->unit(789));
        $layout = $input['configuration']['layout'];
        $store->saveUnit(789,0,$layout,[],true);
        [$backup] = $load();
        $suggested = stream_get_contents($backup->download('unit',789,null,'Example',[]));
        self::assertSame('unchanged',$restore($suggested)['layout']);
        self::assertSame('suggested',$store->unit(789)['state']);
        $store->saveUnit(789,1,$layout,['bedroom:1'=>['queen'=>1]]);
        $configured = $store->unit(789);
        self::assertSame('retain',$restore($auto)['layout']);
        self::assertSame($configured,$store->unit(789));
        [$backup] = $load();
        $bytes = stream_get_contents($backup->download('unit',789,null,'Example',[]));
        $store->saveUnit(789,2,$layout,[]);
        self::assertSame('replace',$restore($bytes)['layout']);
        self::assertSame($configured['beds'],$store->unit(789)['beds']);
        self::assertSame('unchanged',$restore($bytes)['layout']);
        self::assertSame(4,$store->unit(789)['revision']);
        [,,$gallery] = $load();
        $ids = [];
        foreach ([33,34] as $width) {
            ob_start();
            imagepng(imagecreatetruecolor($width,23));
            $ids[] = $gallery->upload('unit',789,1,ob_get_clean(),$configured['rooms']['bedroom:1']);
        }
        $gallery->change('unit',789,1,$ids[0],['action'=>'archive']);
        [$backup,,$gallery] = $load();
        $photos = stream_get_contents($backup->download('unit',789,null,'Example',[]));
        $gallery->change('unit',789,1,$ids[0],['action'=>'restore']);
        $gallery->change('unit',789,1,$ids[1],['action'=>'archive']);
        $preview = $restore($photos);
        self::assertSame([1,1],[$preview['archive'],$preview['reactivate']]);
        $states = $db->fetchAllKeyValue('SELECT id,state FROM media_asset WHERE unit_id=789');
        self::assertSame(['archived','ready'],[$states[$ids[0]],$states[$ids[1]]]);
        self::assertSame('replace',$restore($suggested)['layout']);
        self::assertSame('suggested',$store->unit(789)['state']);
        echo "Verified automatic, suggested and configured layouts and both archive transitions\n";
    }

    public static function exercise(Connection $db, ?PrivateFiles $snapshot = null): void
    {
        if (($db->getParams()['host'] ?? '') !== '127.0.0.1' || $db->fetchOne('SELECT DATABASE()') !== 'unit_fixture'
            || $db->fetchAllAssociative('SHOW TABLES') || $db->getParams()['user'] !== 'fixture') {
            throw new \LogicException('Expected an empty disposable database.');
        }
        require_once dirname(__DIR__, 2).'/migrations/Version20261227000400.php';
        require_once dirname(__DIR__, 2).'/migrations/Version20261227000500.php';
        require_once dirname(__DIR__, 2).'/migrations/Version20261227000600.php';
        $run = static function (string $class, string $direction) use ($db): void {
            $migration = new $class($db, new NullLogger());
            $migration->$direction(new Schema());
            foreach ($migration->getSql() as $sql) {
                $db->executeStatement($sql->getStatement(), $sql->getParameters(), $sql->getTypes());
            }
        };
        $db->executeStatement('CREATE TABLE condo (id INT PRIMARY KEY)');
        $db->executeStatement('CREATE TABLE unit (id INT PRIMARY KEY, condo_id INT)');
        $run(Version20261227000400::class, 'up');
        $run(Version20261227000500::class, 'up');
        $run(Version20261227000500::class, 'down');
        $run(Version20261227000500::class, 'up');
        $run(\DoctrineMigrations\Version20261227000600::class,'up');
        $run(\DoctrineMigrations\Version20261227000600::class,'down');
        $run(\DoctrineMigrations\Version20261227000600::class,'up');
        $files = $snapshot ?? self::fixture();
        $src = $files->db;
        $units = $src->fetchFirstColumn('SELECT unit_id FROM room_plan');
        $condos = $src->fetchFirstColumn('SELECT condo_id FROM condo_amenities');
        self::assertCount(1, $units);
        self::assertCount(1, $condos);
        $unit = $units[0];
        $condo = $condos[0];
        $db->insert('condo', ['id'=>$condo]);
        $db->insert('unit', ['id'=>$unit,'condo_id'=>$condo]);
        (new LocalConfiguration($db, new ConfigurationStore($db)))->import($files);
        $dir = sys_get_temp_dir().'/hausin-rehearsal-'.bin2hex(random_bytes(16));
        if (!mkdir($dir, 0700)) throw new \RuntimeException();
        try {
            $disk = new PrivateDisk($dir);
            if (!$snapshot) {
                $empty = new PrivateFiles(':memory:', workspace: new \App\Service\Storage\MysqlWorkspace($db,$disk));
                self::assertSame([], (new Gallery($empty))->photos('unit',$unit));
                self::assertSame(0,$db->fetchOne('SELECT COUNT(*) FROM media_import'));
            }
            $transfer = new PilotPhotoTransfer($db, $disk);
            if (!$snapshot) {
                // Fail after object staging. No partially imported metadata may become visible.
                $db->update('unit', ['condo_id'=>null], ['id'=>$unit]);
                try {
                    $transfer->copy($src);
                    self::fail('Invalid shared channel imported');
                } catch (NotFoundHttpException) {
                    self::assertSame(0, $db->fetchOne('SELECT COUNT(*) FROM media_asset'));
                    self::assertSame('staging', $db->fetchOne('SELECT state FROM media_import'));
                }
                $db->update('unit', ['condo_id'=>$condo], ['id'=>$unit]);
            }
            $count = $src->fetchOne('SELECT COUNT(*) FROM objects');
            self::assertSame(['verified'=>$count,'copied'=>true], $transfer->copy($src));
            self::assertSame(['verified'=>$count,'copied'=>false], $transfer->copy($src));
            foreach (['photos'=>'media_asset','picture_channels'=>'media_channel','area_descriptions'=>'media_description','file_events'=>'media_event'] as $from=>$to) {
                self::assertSame($src->fetchOne("SELECT COUNT(*) FROM $from"), $db->fetchOne("SELECT COUNT(*) FROM $to"));
            }
            self::assertSame($src->fetchOne('SELECT COUNT(*) FROM photo_room'), $db->fetchOne('SELECT COUNT(room_id) FROM media_asset'));
            self::assertSame($src->fetchOne('SELECT COUNT(*) FROM photo_guide'), $db->fetchOne('SELECT COUNT(recommendation) FROM media_asset'));
            foreach ($db->fetchAllAssociative('SELECT * FROM media_asset') as $asset) {
                $original = $src->fetchAssociative("SELECT p.*,n.filename,t.caption_es,t.alt_es,g.recommendation
                    FROM photos p LEFT JOIN photo_translations t ON t.photo_id=p.id
                    LEFT JOIN photo_upload_names n ON n.photo_id=p.id LEFT JOIN photo_guide g ON g.photo_id=p.id WHERE p.id=?", [$asset['id']]);
                foreach (['caption','alt','caption_es','alt_es','position','cover','division'] as $field) {
                    self::assertTrue($asset[$field] === ($original[$field] ?? ''), "Changed $field");
                }
                self::assertTrue($asset['original_name'] === $original['filename']);
                self::assertTrue(json_decode($asset['recommendation'] ?? 'null', true) == json_decode($original['recommendation'] ?? 'null', true));
                self::assertSame($original['owner_id'], $asset[$original['owner_type'].'_id']);
            }
            self::assertSame($src->fetchOne('SELECT COUNT(*) FROM photos WHERE owner_type="condo" AND division NOT IN ("","Other")'),
                $db->fetchOne('SELECT COUNT(area_id) FROM media_asset'));
            $library = new MediaLibrary($db, $disk);
            $id = $db->fetchOne('SELECT id FROM media_asset WHERE condo_id=? LIMIT 1', [$condo]);
            if (!$snapshot) {
                self::dashboard($db, $disk, $unit, $id);
                self::dashboard($db, $disk, $unit, $id, true);
                self::recovery($db,$disk,$id);
                ob_start();
                imagepng(imagecreatetruecolor(55, 37));
                $bytes = ob_get_clean();
                $room = $db->fetchOne("SELECT id FROM unit_room WHERE unit_id=? AND room_type='studio' AND active=1", [$unit]);
                $failure = self::failingObjects($disk);
                try {
                    (new MediaLibrary($db,$failure))->upload('unit',$unit,1,$bytes,'sample.png',$room);
                    self::fail('Failed upload visible');
                } catch (\RuntimeException $e) {
                    self::assertSame('Interrupted',$e->getMessage());
                    self::assertCount($count,glob("$dir/*"));
                }
                $recovery = new \App\Service\Storage\MediaRecovery($db,$disk);
                self::assertSame(1,$recovery::report($db)['pending']);
                $db->executeStatement('UPDATE media_pending_upload SET retry_at=CURRENT_TIMESTAMP');
                self::assertSame(1,$recovery->retry(2)['recovered']);
                self::assertSame(0,$recovery::report($db)['pending']);
                $new = $library->upload('unit',$unit,1,$bytes,'sample.png',$room);
                self::assertSame($bytes,$library->read('unit',$unit,$new,'original')['bytes']);
                self::assertSame(3,$db->fetchOne('SELECT COUNT(*) FROM media_variant WHERE asset_id=?',[$new]));
                self::assertSame($room,$db->fetchOne('SELECT room_id FROM media_asset WHERE id=?',[$new]));
                try {
                    $library->upload('unit',$unit,1,$bytes,'duplicate.png',$room);
                    self::fail('Duplicate accepted');
                } catch (ConflictHttpException) {}
                $library->edit('unit',$unit,$new,1,1,$room,[
                    'caption'=>'Studio','alt'=>'Desk','captionEs'=>'Estudio','altEs'=>'Escritorio','labels'=>[],
                ]);
                $edited = array_column($library->gallery('unit',$unit),null,'id')[$new];
                self::assertSame('Escritorio',$edited['alt_es']);
                self::assertArrayNotHasKey('object_key',$edited);
                try {
                    $library->changeState('unit',$unit,$new,1,'deleted',1);
                    self::fail('Accepted stale revision');
                } catch (ConflictHttpException) {}
                $library->changeState('unit',$unit,$new,2,'deleted',1);
                $library->cleanup($new);
            }
            self::assertSame($files->contents($id,'thumbnail')['bytes'],$library->preview('condo',$condo,$id,'thumbnail')['bytes']);
            try {
                $library->preview('unit',$unit,$id,'preview');
                self::fail('Shared thumbnail served as unit-owned');
            } catch (NotFoundHttpException) {}
            $order = $src->fetchFirstColumn("SELECT file_id FROM picture_channels WHERE channel='Internal' ORDER BY position");
            self::assertSame($src->fetchOne("SELECT file_id FROM picture_channels WHERE channel='Internal' AND main=1"),
                $db->fetchOne("SELECT asset_id FROM media_channel WHERE channel='Internal' AND is_main=1"));
            self::assertSame($order, array_column($library->channel($unit, 'Internal'), 'asset_id'));
            self::assertSame($files->contents($id, 'original')['bytes'], $library->read('unit', $unit, $id, 'original')['bytes']);
            try {
                $library->changeState('unit', $unit, $id, 1, 'deleted', 1);
                self::fail('Unit deleted shared picture');
            } catch (ConflictHttpException) {}
            $db->update('unit', ['condo_id'=>null], ['id'=>$unit]);
            self::assertNotContains($id, array_column($library->channel($unit, 'Internal'), 'asset_id'));
            try {
                $library->read('unit', $unit, $id, 'preview');
                self::fail('Former condo picture readable');
            } catch (NotFoundHttpException) {}
            $library->changeState('condo', $condo, $id, 1, 'archived', 1);
            $library->changeState('condo', $condo, $id, 2, 'ready', 1);
            $library->changeState('condo', $condo, $id, 3, 'deleted', 1);
            self::assertSame(1, $db->fetchOne('SELECT COUNT(*) FROM media_cleanup'));
            $db->beginTransaction();
            try {
                $library->cleanup($id);
                self::fail('Removed files within an open transaction');
            } catch (\LogicException) {
                self::assertSame($count, count(glob("$dir/*")));
            } finally {
                $db->rollBack();
            }
            $broken = new class($disk) implements \App\Service\Storage\PrivateObjects {
                private int $calls = 0;
                public function __construct(private PrivateDisk $disk) {}
                public function put(string $key,string $bytes): void { throw new \LogicException(); }
                public function read(string $key,string $checksum): string { return $this->disk->read($key,$checksum); }
                public function remove(string $key,string $checksum): void {
                    if (++$this->calls === 2) throw new \RuntimeException('timeout');
                    $this->disk->remove($key,$checksum);
                }
            };
            $worker = new \App\Service\Storage\MediaRecovery($db,$broken);
            self::assertSame(1,$worker->retry(5)['failed']);
            self::assertSame(2,$db->fetchOne('SELECT COUNT(*) FROM media_variant WHERE asset_id=?',[$id]));
            self::assertSame(0,$worker->retry(5)['failed']);
            $db->executeStatement('UPDATE media_cleanup SET retry_at=CURRENT_TIMESTAMP');
            self::assertSame(1,$worker->retry(5)['recovered']);
            $library->cleanup($id);
            self::assertSame($count-3, count(glob("$dir/*")));
            try {
                $run(Version20261227000500::class, 'down');
                self::fail('Populated down accepted');
            } catch (AbortMigration) {}
            if (!$snapshot) self::backupRoundTrip($db,$disk);
            echo "Verified $count objects, repeat import, sharing, archive, interrupted upload, partial deletion, repair and rollback safeguards\n";
        } finally {
            foreach (glob("$dir/*") as $file) unlink($file);
            if (!rmdir($dir)) throw new \RuntimeException('Check temporary object cleanup.');
        }
    }
}

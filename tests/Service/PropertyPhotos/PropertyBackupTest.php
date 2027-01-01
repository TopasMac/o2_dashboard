<?php
namespace App\Tests\Service\PropertyPhotos;

use App\Service\PropertyPhotos\{PropertyBackup, BackupArchive, ImportBatches, Gallery, RoomPlan, UnitLayout, SharedGallery, UnitPictures, ListingGuideProgress, CondoAmenities};
use App\Service\Storage\PrivateFiles;
use Doctrine\ORM\{EntityManager, ORMSetup};
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\{BadRequestHttpException, ConflictHttpException};

final class PropertyBackupTest extends TestCase
{
    private PrivateFiles $files;
    private PropertyBackup $service;
    private Gallery $gallery;
    private string $bytes;
    private string $root;

    protected function setUp(): void
    {
        $this->files = $files = new PrivateFiles(':memory:');
        $db = $files->db;
        $this->gallery = $gallery = new Gallery($files);
        $config = ORMSetup::createAttributeMetadataConfiguration([], true);
        $config->setNamingStrategy(new \Doctrine\ORM\Mapping\UnderscoreNamingStrategy());
        $em = new EntityManager($db, $config);
        $db->executeStatement('CREATE TABLE unit (id INTEGER, unit_name TEXT, condo_id INTEGER)');
        $db->executeStatement("INSERT INTO unit VALUES (1,'Example',NULL)");
        $db->executeStatement('CREATE TABLE airbnb_listing_draft(scope_key TEXT PRIMARY KEY, revision INT, payload TEXT)');
        $db->executeStatement('CREATE TABLE unit_listing_guide (unit_id INTEGER PRIMARY KEY, checks_json TEXT)');
        $shared = new SharedGallery($files,$gallery,new UnitPictures($files,$gallery),$em,new ListingGuideProgress($db));
        $this->root = sys_get_temp_dir().'/test-backup-'.bin2hex(random_bytes(12));
        $this->service = new PropertyBackup($files,$db,new BackupArchive(random_bytes(32),new ImportBatches($this->root)),$shared,'test');
    }

    protected function tearDown(): void
    {
        if (!is_dir($this->root)) return;
        foreach (glob($this->root.'/*') as $path) unlink($path);
        rmdir($this->root);
    }

    private function png(int $width): string
    {
        ob_start();
        imagepng(imagecreatetruecolor($width, 24));
        return ob_get_clean();
    }

    private function send(string $type, array $extra = [], int $id = 1, int $actor = 7): array
    {
        $stream = tmpfile();
        $header = $extra + ['number'=>1,'total'=>1,'mode'=>'preview'];
        fwrite($stream,json_encode($header)."\n".$this->bytes);
        rewind($stream);
        return $this->service->upload($stream,$type,$id,null,$actor);
    }

    private function download(string $type): void
    {
        $this->bytes = stream_get_contents($this->service->download($type,1,null,'Test',[]));
        self::assertStringStartsWith('PK',$this->bytes);
        self::assertStringNotContainsString('Private title',$this->bytes);
    }

    public function testRoundTripAndArchiveLaterAdditions(): void
    {
        $db = $this->files->db;
        $plan = new RoomPlan($this->files);
        $rooms = [['type'=>'bedroom','beds'=>['queen'=>1],'customName'=>'']];
        $room = $plan->save(1,[],['revision'=>0,'rooms'=>$rooms,'layout'=>UnitLayout::initial([], $rooms,true)])['rooms'][0]['id'];
        $photo = $this->gallery->upload('unit',1,7,$this->png(33),$room);
        $this->gallery->saveArea('unit',1,['key'=>$room,'description'=>'Bed']);
        $this->gallery->upload('unit',1,7,$this->png(35),'other');
        $db->insert('airbnb_listing_draft',['scope_key'=>'listing-1','revision'=>3,'payload'=>'{"title":"Private title"}']);
        $db->insert('unit_listing_guide',['unit_id'=>1,'checks_json'=>json_encode(["photo:$photo:0"=>true])]);
        $db->insert('picture_channels',['unit_id'=>1,'channel'=>'Airbnb','position'=>0,'file_id'=>$photo,'main'=>1]);
        $this->download('unit');
        $db->update('airbnb_listing_draft',['payload'=>'{}','revision'=>4],['scope_key'=>'listing-1']);
        $db->update('unit_listing_guide',['checks_json'=>'[]'],['unit_id'=>1]);
        $db->delete('picture_channels',['unit_id'=>1]);
        $this->gallery->change('unit',1,7,$photo,['action'=>'delete']);
        $extra = $this->gallery->upload('unit',1,7,$this->png(32),'other');
        $preview = $this->send('unit');
        self::assertSame(1,$preview['archive']);
        self::assertSame('[]',$db->fetchOne('SELECT checks_json FROM unit_listing_guide'));
        $this->send('unit',['mode'=>'restore']+$preview);
        self::assertSame(1,$db->fetchOne('SELECT archived FROM photos WHERE id=?',[$extra]));
        $restored = $db->fetchOne('SELECT file_id FROM picture_channels');
        self::assertSame($this->png(33),$this->files->contents($restored,'original')['bytes']);
        self::assertSame($room,$db->fetchOne('SELECT room_id FROM photo_room WHERE photo_id=?',[$restored]));
        self::assertSame(["photo:$restored:0"=>true],(new ListingGuideProgress($db))->read(1));
        $again = $this->send('unit');
        self::assertSame(0,$again['archive']);
        $this->send('unit',['mode'=>'restore']+$again);
        self::assertSame(3,$db->fetchOne('SELECT COUNT(*) FROM photos'));
        self::assertSame($restored,$db->fetchOne('SELECT file_id FROM picture_channels'));
        self::assertStringContainsString('Private title',$db->fetchOne('SELECT payload FROM airbnb_listing_draft'));
    }

    public function testCondoAndStalePreview(): void
    {
        $db = $this->files->db;
        CondoAmenities::save($db,1,['revision'=>0,'amenities'=>['pool'=>1]]);
        $photo = $this->gallery->upload('condo',1,7,$this->png(42),area:'Pool');
        $this->gallery->change('condo',1,7,$photo,['action'=>'archive']);
        $this->download('condo');
        $preview = $this->send('condo');
        CondoAmenities::save($db,1,['revision'=>1,'amenities'=>['pool'=>0]]);
        try {
            $this->send('condo',['mode'=>'restore']+$preview);
            self::fail('Accepted stale preview');
        } catch (ConflictHttpException) {
            self::assertSame(0,CondoAmenities::read($db,1)['amenities']['pool']);
        }
        $this->gallery->change('condo',1,7,$photo,['action'=>'restore']);
        $this->send('condo',['mode'=>'restore']+$this->send('condo'));
        self::assertSame(1,CondoAmenities::read($db,1)['amenities']['pool']);
        self::assertCount(1,$this->gallery->photos('condo',1,true));
    }

    public function testTwoChunksReassembledAndNeverCommittedDuringPreview(): void
    {
        $this->download('unit');
        $parts = str_split($this->bytes,(int)ceil(strlen($this->bytes)/2));
        $digests = array_map(fn ($part) => hash('sha256',$part),$parts);
        $this->bytes = $parts[0];
        $first = $this->send('unit',['number'=>1,'total'=>2,'digests'=>$digests]);
        self::assertArrayHasKey('session',$first);
        $this->bytes = $parts[1];
        $review = $this->send('unit',['number'=>2,'total'=>2,'digests'=>$digests]+$first);
        self::assertArrayHasKey('ticket',$review);
        self::assertSame(0,$this->files->db->fetchOne('SELECT COUNT(*) FROM room_plan'));
        self::assertSame([],glob($this->root.'/*.part'));
    }

    public function testLateFailureRollsBackGallery(): void
    {
        $this->download('unit');
        $this->gallery->upload('unit',1,7,$this->png(32),'other');
        $this->files->db->insert('airbnb_listing_draft',['scope_key'=>'listing-1','revision'=>1,'payload'=>'{"title":"New"}']);
        $preview = $this->send('unit');
        $this->files->db->executeStatement("CREATE TRIGGER fail BEFORE UPDATE ON airbnb_listing_draft BEGIN SELECT RAISE(ABORT,'test'); END");
        try {
            $this->send('unit',['mode'=>'restore']+$preview);
            self::fail('Expected write failure');
        } catch (\Doctrine\DBAL\Exception) {
            self::assertCount(1,$this->gallery->photos('unit',1));
            self::assertSame(0,$this->files->db->fetchOne('SELECT COUNT(*) FROM room_plan'));
        }
    }

    public function testRejectWrongPropertyActorAndCorruptArchive(): void
    {
        $this->download('unit');
        foreach ([['unit',2],['condo',1]] as [$type,$id]) {
            try { $this->send($type,[],$id); self::fail('Wrong owner'); }
            catch (BadRequestHttpException) { self::assertTrue(true); }
        }
        $preview = $this->send('unit');
        try { $this->send('unit',['mode'=>'restore']+$preview,1,8); self::fail('Wrong actor'); }
        catch (ConflictHttpException) { self::assertTrue(true); }
        $this->bytes[70] = $this->bytes[70] ^ "\x01";
        $this->expectException(BadRequestHttpException::class);
        $this->send('unit');
    }
}

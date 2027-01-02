<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Controller\Api\OnboardingController;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Security\Http\Attribute\IsGranted;

final class OnboardingTest extends TestCase
{
    private Connection $db;
    private OnboardingController $controller;
    private const LAYOUT = [
        'bedroom'=>0, 'pax'=>2, 'bathroom'=>1, 'half_bath'=>0, 'cooking'=>'kitchenette',
        'living'=>0, 'dining'=>3, 'dining_seats'=>2, 'outdoor'=>'balcony',
        'pool'=>0, 'rooftop'=>0, 'laundry'=>0, 'office'=>0,
    ];

    protected function setUp(): void
    {
        $this->db = DriverManager::getConnection(['driver'=>'pdo_sqlite', 'memory'=>true]);
        $this->db->executeStatement('PRAGMA foreign_keys=ON');
        $this->db->executeStatement('CREATE TABLE onboarding_assessment (
            id INTEGER PRIMARY KEY, name TEXT, layout TEXT, beds TEXT, revision INTEGER, simulation_language TEXT,
            client_name TEXT, email TEXT, phone TEXT, updated_at TEXT, guide_pdf BLOB, pdf_revision INTEGER, pillow_sizes TEXT,
            cost_simulation INTEGER DEFAULT 0, photography_cents INTEGER,
            standard_adjustments TEXT, requested_items TEXT, cost_source_id INTEGER UNIQUE REFERENCES onboarding_assessment(id) ON DELETE SET NULL)');
        $this->controller = new OnboardingController();
    }

    private function save(array $input, ?int $id = null): int
    {
        $request = Request::create('/api/admin/onboarding'.($id ? '/'.$id : ''), $id ? 'PUT' : 'POST', [], [], [], [], json_encode($input, JSON_THROW_ON_ERROR));
        return $this->controller->save($this->db, $request, $id)->getStatusCode();
    }

    public function testAdminDraftWithoutUnitsAndStaleEdit(): void
    {
        $guard = (new \ReflectionClass($this->controller))->getAttributes(IsGranted::class);
        self::assertSame(['ROLE_ADMIN'], $guard[0]->getArguments());
        $draft = ['name'=>'Example', 'layout'=>['pax'=>null] + self::LAYOUT, 'beds'=>[]];
        self::assertSame(201, $this->save($draft));
        $edit = ['revision'=>1, 'layout'=>self::LAYOUT, 'beds'=>['studio:1'=>['queen'=>1]]] + $draft;
        self::assertSame(200, $this->save($edit, 1));
        self::assertSame(409, $this->save($edit, 1));
        $rows = json_decode($this->controller->index($this->db)->getContent(), true);
        self::assertSame([['id'=>1,'name'=>'Example','layout'=>self::LAYOUT,'beds'=>$edit['beds'],'revision'=>2,'simulation_language'=>null]], $rows);
    }

    public function testRoomPillowSizeIsIndependentOfBedType(): void
    {
        $draft = ['name'=>'Example','layout'=>self::LAYOUT,'beds'=>['studio:1'=>['single'=>1]]];
        self::assertSame(400, $this->save($draft + ['pillow_sizes'=>['studio:1'=>'queen']]));
        self::assertSame(400, $this->save($draft + ['pillow_sizes'=>['bedroom:1'=>'king']]));
        self::assertSame(201, $this->save($draft + ['pillow_sizes'=>['studio:1'=>'king']]));
        $rows = json_decode($this->controller->index($this->db)->getContent(), true);
        self::assertSame(['studio:1'=>'king'], $rows[0]['pillow_sizes']);
    }

    public function testSeparateCostSimulationAndPhotography(): void
    {
        $client = ['name'=>'Unit', 'layout'=>self::LAYOUT, 'beds'=>['studio:1'=>['single'=>1]],
            'client_name'=>'Client','phone'=>'123','email'=>'test@example.com','simulation_language'=>'en'];
        $new = ['cost_simulation'=>true] + $client;
        $guide = "%PDF-1.4\nguide\n%%EOF";
        self::assertSame(201, $this->save($client + ['pdf_base64'=>base64_encode($guide)]));
        self::assertSame(201, $this->save($new + ['photography_cents'=>null]));
        $read = fn() => array_column(json_decode($this->controller->index($this->db)->getContent(), true), null, 'id')[2];
        self::assertTrue($read()['cost_simulation']);
        self::assertNull($read()['photography_cents']);
        self::assertSame(200, $this->save($new + ['revision'=>1,'photography_cents'=>0], 2));
        self::assertSame(0, $read()['photography_cents']);
        self::assertSame(200, $this->save($new + ['revision'=>2,'photography_cents'=>12345], 2));
        self::assertSame(12345, $read()['photography_cents']);
        self::assertSame(409, $this->save($client + ['revision'=>3], 2));
        self::assertSame(409, $this->save($new + ['revision'=>1], 1));
        self::assertSame($guide, $this->controller->pdf($this->db, 1)->getContent());
        foreach ([-1, 0.01, '100', 4294967296] as $bad) {
            self::assertSame(400, $this->save($new + ['photography_cents'=>$bad]));
        }
        self::assertSame(400, $this->save($client + ['photography_cents'=>0]));
        self::assertSame(400, $this->save(['simulation_language'=>null] + $new));
    }

    public function testOnlyCostPdfAcceptsMinimalLayout(): void
    {
        $layout = ['bedroom'=>0,'pax'=>2,'bathroom'=>1] + array_fill_keys(array_keys(self::LAYOUT), null);
        $row = ['name'=>'Home','simulation_language'=>'en','layout'=>$layout,'beds'=>['studio:1'=>['king'=>1]],
            'client_name'=>'Test','phone'=>'123','email'=>'test@example.com','pdf_base64'=>base64_encode("%PDF-1.4\n%%EOF")];
        self::assertSame(400, $this->save($row));
        $row['cost_simulation'] = true;
        self::assertSame(201, $this->save($row));
        foreach (['bedroom','pax','bathroom'] as $field) {
            self::assertSame(400, $this->save(['layout'=>[$field=>null] + $layout] + $row));
        }
        self::assertSame(400, $this->save(['beds'=>[]] + $row));
    }

    public function testLinkedReportUsesSourceIdAndSurvivesGuideDeletion(): void
    {
        $row = ['name'=>'Home','simulation_language'=>'en','layout'=>self::LAYOUT,'beds'=>[]];
        self::assertSame(201, $this->save($row));
        self::assertSame(201, $this->save($row));
        $cost = ['cost_simulation'=>true] + $row;
        self::assertSame(201, $this->save(['cost_source_id'=>1] + $cost));
        self::assertSame(409, $this->save(['cost_source_id'=>1] + $cost));
        self::assertSame(409, $this->save(['cost_source_id'=>3] + $cost));
        self::assertSame(201, $this->save(['cost_source_id'=>2] + $cost));
        self::assertSame(200, $this->save(['revision'=>1,'name'=>'Updated'] + $cost, 3));
        $rows = fn() => array_column(json_decode($this->controller->index($this->db)->getContent(), true), null, 'id');
        self::assertSame(1, $rows()[3]['cost_source_id']);
        $this->controller->deleteSimulation($this->db, Request::create('/?revision=1', 'DELETE'), 1);
        self::assertArrayNotHasKey('cost_source_id', $rows()[3]);
        self::assertSame('Updated', $rows()[3]['name']);
        self::assertSame(2, $rows()[4]['cost_source_id']);
    }

    public function testCostFirstPairAndOnboardingSource(): void
    {
        $row = ['name'=>'Home','layout'=>self::LAYOUT,'beds'=>[]];
        $guide = ['simulation_language'=>'en'] + $row;
        $cost = ['cost_simulation'=>true] + $guide;
        self::assertSame(201, $this->save($row));
        self::assertSame(201, $this->save(['cost_source_id'=>1] + $cost));
        self::assertSame(201, $this->save(['cost_source_id'=>2] + $guide));
        self::assertSame(409, $this->save(['cost_source_id'=>2] + $guide));
        self::assertSame(409, $this->save(['cost_source_id'=>3] + $cost));
        self::assertSame(201, $this->save($cost));
        self::assertSame(201, $this->save(['cost_source_id'=>4] + $guide));
        self::assertSame(4, $this->db->fetchOne('SELECT cost_source_id FROM onboarding_assessment WHERE id=5'));
        $this->controller->deleteSimulation($this->db, Request::create('/?revision=1', 'DELETE'), 4);
        self::assertNull($this->db->fetchOne('SELECT cost_source_id FROM onboarding_assessment WHERE id=5'));
    }

    public static function purchasingSets(): iterable
    {
        foreach ([136=>138, 86=>90, 87=>91, 88=>92, 89=>93] as $reference=>$component) {
            foreach (['secondary', 'primary', 'both', 'neither'] as $mode) {
                foreach ([3, 0] as $qty) {
                    yield "$reference $mode qty $qty" => [$reference, $component, $mode, $qty];
                }
            }
        }
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('purchasingSets')]
    public function testStandardPurchasingSet(int $reference, int $component, string $mode, int $qty): void
    {
        $this->db->executeStatement('CREATE TABLE unit_amenity_catalog (id INTEGER, kind TEXT, active INTEGER, procurement TEXT)');
        foreach (['primary'=>$reference, 'secondary'=>$component] as $role=>$id) {
            $this->db->insert('unit_amenity_catalog', ['id'=>$id, 'kind'=>'item', 'active'=>1,
                'procurement'=>in_array($mode, [$role,'both'], true) ? 'standard' : 'on_request']);
        }
        $bed = [86=>'king',87=>'queen',88=>'double',89=>'single'][$reference] ?? 'king';
        $cost = ['name'=>'Home','simulation_language'=>'en','cost_simulation'=>true,'layout'=>self::LAYOUT,
            'beds'=>['studio:1'=>[$bed=>1]], 'client_name'=>'Test','phone'=>'123','email'=>'test@example.com',
            'pdf_base64'=>base64_encode("%PDF-1.4\nfirst\n%%EOF")];
        $line = ['item_id'=>$reference,'unit'=>'set','qty'=>$qty];
        $result = $this->save(['standard_adjustments'=>[$line]] + $cost);
        if ($mode === 'neither') {
            self::assertSame(400, $result);
            return;
        }
        self::assertSame(201, $result);
        $read = fn() => json_decode($this->controller->index($this->db)->getContent(), true)[0];
        self::assertSame([$line], $read()['standard_adjustments']);
        $line['qty'] = $qty ? 0 : 3;
        self::assertSame(200, $this->save(['revision'=>1, 'standard_adjustments'=>[$line],
            'pdf_base64'=>base64_encode("%PDF-1.4\nreplacement\n%%EOF")] + $cost, 1));
        self::assertSame([$line], $read()['standard_adjustments']);
        self::assertSame(2, $read()['pdf_revision']);
        self::assertSame(200, $this->save(['revision'=>2,'standard_adjustments'=>[]]+$cost, 1));
        self::assertArrayNotHasKey('standard_adjustments', $read());
    }

    public function testCostAdjustmentsAreValidatedAndCanBeReset(): void
    {
        $this->db->executeStatement('CREATE TABLE unit_amenity_catalog (id INTEGER, kind TEXT, active INTEGER, procurement TEXT)');
        $this->db->executeStatement("INSERT INTO unit_amenity_catalog VALUES (86,'item',1,'on_request'),(136,'item',1,'on_request'),
            (90,'item',1,'standard'),(138,'item',1,'standard'),(5,'item',1,'on_request'),(66,'item',1,'standard'),
            (85,'item',1,'standard'),(67,'item',0,'standard'),(68,'category',1,'standard'),(91,'item',1,'standard'),
            (88,'item',0,'on_request'),(92,'item',1,'standard')");
        $guide = ['name'=>'Home','layout'=>self::LAYOUT,'beds'=>[],'simulation_language'=>'es'];
        $cost = ['cost_simulation'=>true] + $guide;
        $line = ['item_id'=>86,'unit'=>'set','qty'=>3];
        $changes = ['standard_adjustments'=>json_decode(file_get_contents(
            __DIR__.'/../../frontend/src/pages/onboarding/__fixtures__/setAdjustments.json'
        ), true, 512, JSON_THROW_ON_ERROR)];
        self::assertSame(400, $this->save($changes + $guide));
        foreach ([[$line,$line], [['qty'=>-1]+$line], [['qty'=>1.5]+$line], [['qty'=>10000]+$line],
            [['item_id'=>5]+$line], [['unit'=>'box']+$line], [['item_id'=>404]+$line]] as $bad) {
            self::assertSame(400, $this->save(['standard_adjustments'=>$bad]+$cost));
        }
        foreach ([5,66,85,90,138,67,68,87,88] as $id) {
            self::assertSame(400, $this->save(['standard_adjustments'=>[['item_id'=>$id]+$line]]+$cost));
        }
        foreach ([5,85,86,90,136,138,67,68,404] as $id) {
            self::assertSame(400, $this->save(['standard_adjustments'=>[['item_id'=>$id,'unit'=>'each','qty'=>3]]]+$cost));
        }
        self::assertSame(201, $this->save($changes + $cost));
        $read = fn() => json_decode($this->controller->index($this->db)->getContent(), true)[0];
        self::assertSame($changes['standard_adjustments'], $read()['standard_adjustments']);
        self::assertSame(200, $this->save(['standard_adjustments'=>[], 'revision'=>1]+$cost, 1));
        self::assertArrayNotHasKey('standard_adjustments', $read());
        self::assertSame(200, $this->save(['revision'=>2,'standard_adjustments'=>[['item_id'=>66,'unit'=>'each','qty'=>3]]]+$cost, 1));
    }

    public function testRequestedItemsAreCostOnlyValidatedAndRemovable(): void
    {
        $this->db->executeStatement('CREATE TABLE unit_amenity_catalog (id INTEGER, kind TEXT, active INTEGER, procurement TEXT)');
        $this->db->executeStatement("INSERT INTO unit_amenity_catalog VALUES
            (8,'item',1,'on_request'), (9,'item',1,'standard'), (10,'item',0,'on_request'), (11,'item',1,'on_request')");
        $row = ['name'=>'Home','layout'=>self::LAYOUT,'beds'=>[],'simulation_language'=>'es'];
        $cost = ['cost_simulation'=>true] + $row;
        $line = ['item_id'=>8,'qty'=>3,'quote_cents'=>12050];
        $selection = ['requested_items'=>[$line, ['item_id'=>11,'qty'=>1]]];
        self::assertSame(400, $this->save($selection + $row));
        foreach ([[$line,$line], [['qty'=>0]+$line], [['qty'=>1.5]+$line], [['item_id'=>9]+$line],
            [['item_id'=>10]+$line], [['quote_cents'=>-1]+$line]] as $bad) {
            self::assertSame(400, $this->save(['requested_items'=>$bad]+$cost));
        }
        self::assertSame(201, $this->save($selection + $cost));
        $read = fn() => json_decode($this->controller->index($this->db)->getContent(), true)[0];
        self::assertSame($selection['requested_items'], $read()['requested_items']);
        self::assertSame(200, $this->save(['requested_items'=>[], 'revision'=>1]+$cost, 1));
        self::assertArrayNotHasKey('requested_items', $read());
    }

    public function testSimulationLanguageAndRecordIsolation(): void
    {
        $draft = ['name'=>'Prospect', 'layout'=>self::LAYOUT, 'beds'=>['studio:1'=>['queen'=>1]]];
        self::assertSame(400, $this->save($draft + ['simulation_language'=>'fr']));
        self::assertSame(201, $this->save($draft + ['simulation_language'=>'es']));
        self::assertSame(409, $this->save($draft + ['revision'=>1], 1));
        $edit = $draft + ['revision'=>1, 'simulation_language'=>'en'];
        self::assertSame(200, $this->save($edit, 1));
        self::assertSame(409, $this->save($edit, 1));
        self::assertSame(201, $this->save($draft));
        self::assertSame(409, $this->save($edit, 2));
        $rows = json_decode($this->controller->index($this->db)->getContent(), true);
        $byId = array_column($rows, null, 'id');
        self::assertNull($byId[2]['simulation_language']);
        self::assertSame('en', $byId[1]['simulation_language']);
        self::assertSame($draft['beds'], $byId[1]['beds']);
    }

    public function testSimulationContactsAndServerDate(): void
    {
        $draft = ['name'=>'Example', 'layout'=>self::LAYOUT, 'beds'=>[], 'simulation_language'=>'en'];
        $sofa = ['beds'=>['studio:1'=>['sofa_bed'=>1]]] + $draft;
        self::assertSame(400, $this->save($sofa));
        self::assertSame(400, $this->save($draft + ['email'=>'invalid']));
        self::assertSame(400, $this->save($draft + ['phone'=>str_repeat('0', 41)]));
        self::assertSame(201, $this->save($draft + [
            'client_name'=>' Test Client ', 'phone'=>'+52 000 000 0000', 'email'=>'test@example.com', 'updated_at'=>'1999-01-01',
        ]));
        $read = fn() => json_decode($this->controller->index($this->db)->getContent(), true)[0];
        $row = $read();
        self::assertSame('Test Client', $row['client_name']);
        self::assertSame('test@example.com', $row['email']);
        self::assertEqualsWithDelta(time(), strtotime($row['updated_at']), 5);
        $this->db->executeStatement('UPDATE onboarding_assessment SET updated_at = NULL');
        self::assertSame(200, $this->save($draft + ['revision'=>1, 'email'=>''], 1));
        self::assertNull($read()['email']);
        self::assertSame('+52 000 000 0000', $read()['phone']);
        self::assertNotNull($read()['updated_at']);
    }

    public function testOnlyLatestSimulationGuideIsAvailable(): void
    {
        $draft = ['name'=>'Example', 'layout'=>self::LAYOUT, 'beds'=>['studio:1'=>['queen'=>1]]];
        $simulation = $draft + ['simulation_language'=>'en', 'client_name'=>'Example', 'email'=>'a@example.com', 'phone'=>'123'];
        $first = "%PDF-1.4\nfirst\n%%EOF\n";
        $next = "%PDF-1.4\nsecond\n%%EOF\n";
        $pdf = ['pdf_base64'=>base64_encode($first)];
        self::assertSame(400, $this->save($draft + $pdf));
        self::assertSame(400, $this->save($simulation + ['pdf_base64'=>base64_encode('invalid')]));
        self::assertSame(400, $this->save(['beds'=>[]] + $simulation + $pdf));
        self::assertSame(201, $this->save($simulation + $pdf));
        $read = fn() => $this->controller->pdf($this->db, 1);
        self::assertSame($first, $read()->getContent());
        self::assertTrue($read()->headers->hasCacheControlDirective('no-store'));
        self::assertSame('application/pdf', $read()->headers->get('Content-Type'));
        self::assertSame(200, $this->save($simulation + ['revision'=>1], 1));
        self::assertSame($first, $read()->getContent());
        self::assertSame(200, $this->save($simulation + ['revision'=>2, 'pdf_base64'=>base64_encode($next)], 1));
        self::assertSame(409, $this->save($simulation + $pdf + ['revision'=>2], 1));
        self::assertSame($next, $read()->getContent());
        $row = json_decode($this->controller->index($this->db)->getContent(), true)[0];
        self::assertSame(3, $row['pdf_revision']);
        self::assertArrayNotHasKey('guide_pdf', $row);
        self::assertSame(201, $this->save($draft));
        self::assertSame(404, $this->controller->pdf($this->db, 2)->getStatusCode());
    }

    public function testDeleteOnlyPermanentlyRemovesTheSelectedSimulationAtItsCurrentRevision(): void
    {
        $draft = ['name'=>'Example', 'layout'=>self::LAYOUT, 'beds'=>['studio:1'=>['king'=>1]]];
        $simulation = $draft + ['simulation_language'=>'en', 'client_name'=>'Example', 'email'=>'a@example.com', 'phone'=>'123'];
        self::assertSame(201, $this->save($draft));
        self::assertSame(201, $this->save($simulation));
        self::assertSame(201, $this->save($simulation));
        self::assertSame(200, $this->save($simulation + ['revision'=>1, 'pdf_base64'=>base64_encode("%PDF-1.4\nexample\n%%EOF")], 2));
        $delete = fn(int $id, array $query) => $this->controller->deleteSimulation(
            $this->db, Request::create('/?'.http_build_query($query), 'DELETE'), $id
        )->getStatusCode();
        self::assertSame(400, $delete(2, []));
        self::assertSame(409, $delete(1, ['revision'=>1]));
        self::assertSame(409, $delete(2, ['revision'=>1]));
        self::assertSame(200, $this->controller->pdf($this->db, 2)->getStatusCode());
        self::assertSame(204, $delete(2, ['revision'=>2]));
        self::assertSame(404, $this->controller->pdf($this->db, 2)->getStatusCode());
        self::assertSame([1, 3], $this->db->fetchFirstColumn('SELECT id FROM onboarding_assessment ORDER BY id'));
        self::assertSame(204, $delete(3, ['revision'=>1]));
    }

    public function testInvalidLayoutAndAssignments(): void
    {
        $draft = ['name'=>'Example', 'layout'=>self::LAYOUT, 'beds'=>[]];
        foreach (['pax'=>0, 'dining'=>0, 'bedroom'=>-1, 'cooking'=>'invalid'] as $key=>$value) {
            self::assertSame(400, $this->save(['layout'=>[$key=>$value] + self::LAYOUT] + $draft));
        }
        foreach (['bedroom:1'=>['king'=>1], 'studio:1'=>['single'=>0], 'living:1'=>['queen'=>1],
            'bathroom:1'=>['king'=>1], 'studio:2'=>['double'=>1]] as $room=>$beds) {
            self::assertSame(400, $this->save(['beds'=>[$room=>$beds]] + $draft));
        }
        self::assertSame(400, $this->save(['name'=>' '] + $draft));
    }
}

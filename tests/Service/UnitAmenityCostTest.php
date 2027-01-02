<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Controller\Api\UnitAmenityCostController;
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Security\Http\Attribute\IsGranted;

final class UnitAmenityCostTest extends TestCase
{
    public function testSetsAndHistory(): void
    {
        $controller = new UnitAmenityCostController();
        self::assertSame(['ROLE_ADMIN'], (new \ReflectionClass($controller))->getAttributes(IsGranted::class)[0]->getArguments());
        $db = DriverManager::getConnection(['driver'=>'pdo_sqlite','memory'=>true]);
        $db->executeStatement('CREATE TABLE unit_amenity_catalog (id INTEGER PRIMARY KEY, kind TEXT, active INTEGER)');
        $db->executeStatement("INSERT INTO unit_amenity_catalog VALUES (86,'item',1),(87,'item',1),(90,'item',1),(66,'item',1),(136,'item',1),(138,'item',1),(139,'item',0),(140,'category',1)");
        $db->executeStatement('CREATE TABLE unit_amenity_cost (id INTEGER PRIMARY KEY, item_id INTEGER, unit TEXT,
            set_name TEXT, package_selling_cents INTEGER, provider TEXT, brand TEXT, website TEXT, purchase_cents INTEGER, package_qty INTEGER, selling_cents INTEGER,
            reviewed_on TEXT, notes TEXT, active INTEGER, second_option INTEGER DEFAULT 0, revision INTEGER DEFAULT 1)');
        $db->executeStatement('CREATE TABLE unit_amenity_cost_part (cost_id INTEGER, item_id INTEGER, qty INTEGER,
            allocated_cents INTEGER, selling_cents INTEGER, PRIMARY KEY(cost_id,item_id))');
        $save = fn ($data, $id = null) => $controller->save($db, Request::create('/', $id ? 'PUT' : 'POST',
            [], [], [], [], json_encode($data)), $id)->getStatusCode();
        $price = ['item_id'=>86,'provider'=>'Test','purchase_cents'=>55000,'package_qty'=>1,
            'selling_cents'=>60000,'reviewed_on'=>'2027-01-01','active'=>true];
        foreach ([['brand'=>str_repeat('a',151)],['website'=>'javascript:bad'],['package_qty'=>0],['item_id'=>90],['reviewed_on'=>'2027-02-29'],
            ['purchase_cents'=>0],['item_id'=>999],['item_id'=>140],['item_id'=>139],['item_id'=>139,'active'=>false],['selling_cents'=>-5]] as $invalid) {
            self::assertSame(400, $save($invalid + $price));
        }
        self::assertSame(201, $save(['brand'=>'  Sample  '] + $price));
        $catalog = json_decode($controller->index($db)->getContent(), true);
        self::assertSame('Sample', $catalog['rows'][0]['brand']);
        self::assertSame('Test', $catalog['rows'][0]['provider']);
        self::assertSame([], array_column($catalog['sets'], 'asin'));
        self::assertSame(201, $save(['item_id'=>87] + $price));
        self::assertSame(201, $save(['revision'=>1, 'selling_cents'=>62500] + $price, 1));
        self::assertSame(409, $save(['revision'=>1] + $price, 1));
        self::assertSame(201, $save(['item_id'=>66,'package_qty'=>12] + $price));
        $rows = json_decode($controller->index($db)->getContent(), true)['rows'];
        self::assertSame(['each','set','set','set'], array_column($rows, 'unit'));
        self::assertSame([true,true,true,false], array_column($rows, 'active'));
        self::assertSame(60000, $rows[3]['selling_cents']);
        self::assertSame(200, $save(['revision'=>2] + $price, 1));
        self::assertSame('Sample', $db->fetchOne('SELECT brand FROM unit_amenity_cost WHERE id=1'));
        self::assertSame([1=>1,2=>1,3=>0,4=>1], $db->fetchAllKeyValue('SELECT id,active FROM unit_amenity_cost ORDER BY id'));

        $bath = ['item_id'=>136, 'qty'=>1, 'allocated_cents'=>40000, 'selling_cents'=>22500];
        $hand = ['item_id'=>138, 'qty'=>1, 'allocated_cents'=>13601, 'selling_cents'=>8000];
        $set = ['format'=>'set', 'unit'=>'each', 'set_name'=>'Towels', 'parts'=>[$bath,$hand],
            'item_id'=>136, 'purchase_cents'=>53601] + $price;
        foreach ([['parts'=>[$bath]], ['parts'=>[$bath,$bath]], ['purchase_cents'=>53600], ['format'=>'other'],
            ['parts'=>[$bath,['item_id'=>140]+$hand]], ['parts'=>[$bath,['item_id'=>999]+$hand]],
            ['parts'=>[$bath,['qty'=>0]+$hand]], ['parts'=>[$bath,['item_id'=>139]+$hand]],
            ['parts'=>[$bath,['selling_cents'=>-1]+$hand]], ['unit'=>'package']] as $invalid) {
            self::assertSame(400, $save($invalid + $set));
        }
        self::assertSame(201, $save($set));
        $first = json_decode($controller->index($db)->getContent(), true)['rows'][0];
        self::assertSame('set', $first['format']);
        self::assertEquals([$bath,$hand], $first['parts']);
        self::assertSame(30500, $first['selling_cents']);
        self::assertSame(201, $save(['revision'=>1,'parts'=>[$bath,['selling_cents'=>8500]+$hand]] + $set, 5));
        self::assertSame(8000, $db->fetchOne('SELECT selling_cents FROM unit_amenity_cost_part WHERE cost_id=5 AND item_id=138'));
        self::assertSame(201, $save(['item_id'=>138,'format'=>'individual'] + $price));
        self::assertSame(0, $db->fetchOne('SELECT active FROM unit_amenity_cost WHERE id=6'));
        self::assertSame(200, $save(['revision'=>2] + $set, 5));
        self::assertSame(0, $db->fetchOne('SELECT active FROM unit_amenity_cost WHERE id=7'));
        self::assertSame(400, $save(['unit'=>'set','parts'=>[['item_id'=>136,'qty'=>2],['item_id'=>138,'qty'=>2]]] + $set));
        self::assertSame(201, $save(['unit'=>'set'] + $set));
        $whole = json_decode($controller->index($db)->getContent(), true)['rows'][0];
        self::assertSame('set', $whole['unit']);
        self::assertSame(60000, $whole['selling_cents']);
        self::assertNull($whole['parts'][0]['allocated_cents']);
        $pairs = ['unit'=>'set','parts'=>[['item_id'=>136,'qty'=>1],['item_id'=>138,'qty'=>1]],
            'package_qty'=>2, 'package_selling_cents'=>60000] + $set;
        self::assertSame(400, $save(['package_qty'=>0] + $pairs));
        self::assertSame(201, $save($pairs));
        $pair = json_decode($controller->index($db)->getContent(), true)['rows'][0];
        self::assertSame(2, $pair['package_qty']);
        self::assertSame([1,1], array_column($pair['parts'], 'qty'));
        self::assertSame(30000, $pair['selling_cents']);
        self::assertSame(53601, $pair['purchase_cents']);
        self::assertSame(60000, $pair['package_selling_cents']);
        self::assertSame(400, $save(['package_selling_cents'=>-1] + $pairs));
        $pack = ['item_id'=>66, 'format'=>'multipack', 'package_qty'=>12, 'package_selling_cents'=>36001] + $price;
        self::assertSame(201, $save($pack));
        $saved = json_decode($controller->index($db)->getContent(), true)['rows'][0];
        self::assertSame(36001, $saved['package_selling_cents']);
        self::assertSame(3000, $saved['selling_cents']);
        // A different package price can round to the same unit price and still deserves a revision.
        self::assertSame(201, $save(['package_selling_cents'=>36002, 'revision'=>1] + $pack, $saved['id']));
        self::assertSame(201, $save(['package_selling_cents'=>60001] + $pairs));
        self::assertSame(30001, json_decode($controller->index($db)->getContent(), true)['rows'][0]['selling_cents']);
        $backup = ['active'=>false, 'second_option'=>true, 'provider'=>'Other supplier'] + $price;
        self::assertSame(400, $save(['active'=>true] + $backup));
        self::assertSame(400, $save(['second_option'=>'yes'] + $backup));
        $current = $db->fetchAssociative('SELECT * FROM unit_amenity_cost WHERE item_id=86 AND active=1');
        self::assertSame(201, $save($backup));
        $second = json_decode($controller->index($db)->getContent(), true)['rows'][0];
        self::assertTrue($second['second_option']);
        self::assertFalse($second['active']);
        self::assertSame(201, $save(['provider'=>'New backup'] + $backup));
        self::assertSame(0, $db->fetchOne('SELECT second_option FROM unit_amenity_cost WHERE id=?', [$second['id']]));
        self::assertSame(409, $save(['revision'=>1] + $backup, $second['id']));
        self::assertSame(1, $db->fetchOne('SELECT COUNT(*) FROM unit_amenity_cost WHERE item_id=86 AND second_option=1'));
        self::assertSame($current, $db->fetchAssociative('SELECT * FROM unit_amenity_cost WHERE item_id=86 AND active=1'));
        self::assertSame(201, $save(['second_option'=>true,'active'=>false] + $set));
        self::assertSame(201, $save(['item_id'=>138] + $backup));
        self::assertSame(0, $db->fetchOne('SELECT COUNT(*) FROM unit_amenity_cost WHERE item_id=136 AND second_option=1'));
        // Whole towels and the split purchase coexist until an individual replaces the split.
        self::assertSame(2, $db->fetchOne('SELECT COUNT(*) FROM unit_amenity_cost WHERE item_id=136 AND active=1'));
        self::assertSame(201, $save(['active'=>false,'second_option'=>true] + $pairs));
        foreach ([136,138] as $id) {
            self::assertSame(201, $save(['item_id'=>$id] + $price));
            self::assertSame(201, $save(['item_id'=>$id] + $backup));
        }
        self::assertSame(201, $save($pairs));
        foreach (['active', 'second_option'] as $slot) {
            self::assertSame(['136:each','136:set','138:each'], $db->fetchFirstColumn(
                "SELECT item_id || ':' || unit FROM unit_amenity_cost WHERE item_id IN (136,138) AND $slot=1 ORDER BY item_id, unit"
            ));
        }
        self::assertSame(400, $save(['format'=>'individual','unit'=>'each'] + $price));
        self::assertSame(400, $save(['format'=>'multipack'] + $price));
        self::assertSame(400, $save(['item_id'=>66,'format'=>'individual','package_qty'=>2] + $price));
    }
}

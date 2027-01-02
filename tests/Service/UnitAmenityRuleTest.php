<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Controller\Api\UnitAmenityController;
use App\Service\UnitAmenityRule;
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\Security\Http\Attribute\IsGranted;

final class UnitAmenityRuleTest extends TestCase
{
    public function testRules(): void
    {
        $scope = ['rooms'=>['bedroom','living'], 'types'=>['Studio','2 Bdr']];
        foreach (['unit','guest','room'] as $basis) {
            $input = $scope + compact('basis') + ['qty'=>2];
            $expected = $input + ['classification'=>'essential'];
            if ($basis === 'guest') {
                $expected += ['additional'=>0, 'minimumTotal'=>0];
            }
            self::assertEquals($expected, UnitAmenityRule::validate($input));
        }
        $rule = UnitAmenityRule::validate($scope + ['basis'=>'bed','beds'=>['king'=>2,'queen'=>2,'double'=>2,'single'=>1]]);
        self::assertSame(1, $rule['beds']['single']);
        self::assertSame(0, $rule['beds']['bunk']);
        $rule = UnitAmenityRule::validate($scope + ['basis'=>'range','ranges'=>[['from'=>1,'qty'=>1],['from'=>3,'qty'=>2]]]);
        self::assertSame(2, $rule['ranges'][1]['qty']);
    }

    public function testGuestOptionsAndZeroRanges(): void
    {
        $scope = ['rooms'=>[], 'types'=>[], 'classification'=>'optional'];
        $input = $scope + ['basis'=>'guest', 'qty'=>2, 'additional'=>1, 'minimumTotal'=>6];
        self::assertEquals($input, UnitAmenityRule::validate($input));
        $input = $scope + ['basis'=>'range', 'ranges'=>[['from'=>1,'qty'=>0],['from'=>5,'qty'=>1]]];
        self::assertEquals($input, UnitAmenityRule::validate($input));
    }

    public function testDiningSeats(): void
    {
        $rule = ['basis'=>'dining_seat','qty'=>2,'types'=>[],'rooms'=>['dining','dining_area']];
        self::assertEquals($rule + ['classification'=>'essential'], UnitAmenityRule::validate($rule));
    }

    public function testInvalidRules(): void
    {
        foreach ([
            ['basis'=>'dining_seat','qty'=>0,'rooms'=>['dining']], ['basis'=>'dining_seat','qty'=>1],
            ['basis'=>'dining_seat','qty'=>1,'rooms'=>['dining','living']],
            ['basis'=>'guest','qty'=>1,'minimumTotal'=>-1], ['basis'=>'guest','qty'=>2,'additional'=>1.5],
            ['basis'=>'unit','qty'=>1,'classification'=>'unknown'], ['basis'=>'range','ranges'=>[['from'=>1,'qty'=>-1]]],
            ['basis'=>'room','qty'=>1], ['basis'=>'guest','qty'=>1.2], ['basis'=>'guest','qty'=>0],
            ['basis'=>'unit','qty'=>2,'rooms'=>['hall']], ['basis'=>'bed','beds'=>['king'=>0]],
            ['basis'=>'bed','beds'=>['invalid'=>1]], ['basis'=>'range','ranges'=>[['from'=>2,'qty'=>1]]],
            ['basis'=>'range','ranges'=>[['from'=>1,'qty'=>1],['from'=>1,'qty'=>2]]],
        ] as $rule) {
            try {
                UnitAmenityRule::validate($rule + ['rooms'=>[], 'types'=>[]]);
                self::fail('Invalid rule accepted');
            } catch (BadRequestHttpException $e) {
                self::assertSame(400, $e->getStatusCode());
            }
        }
    }

    private function database(): \Doctrine\DBAL\Connection
    {
        $db = DriverManager::getConnection(['driver'=>'pdo_sqlite','memory'=>true]);
        $db->executeStatement('CREATE TABLE unit_amenity_catalog (id INTEGER PRIMARY KEY, kind TEXT, en TEXT UNIQUE,
            es TEXT UNIQUE, active INTEGER, revision INTEGER, settings TEXT, category_id INTEGER, group_id INTEGER, procurement TEXT)');
        $db->executeStatement('CREATE TABLE unit_amenity_group (id INTEGER PRIMARY KEY, en TEXT UNIQUE,
            es TEXT UNIQUE, active INTEGER, revision INTEGER, settings TEXT)');
        $db->executeStatement('CREATE TABLE unit (id INTEGER, unit_name TEXT)');
        return $db;
    }

    public function testFixedAlternativesUseStableIdsAndPreserveStoredLinks(): void
    {
        $db = $this->database();
        $controller = new UnitAmenityController();
        $save = fn ($data, $id = null) => $controller->save($db, Request::create('/', $id ? 'PUT' : 'POST',
            [], [], [], [], json_encode($data)), $id)->getStatusCode();
        $category = ['kind'=>'category','en'=>'Test','es'=>'Prueba','active'=>true];
        self::assertSame(201, $save($category));
        $rule = ['basis'=>'room','rooms'=>['bedroom','studio'],'types'=>[],'qty'=>1];
        $member = ['kind'=>'item','en'=>'Curtains','es'=>'Cortinas','active'=>true,'category_id'=>1,'settings'=>$rule];
        self::assertSame(400, $save(['group_id'=>1] + $member));
        self::assertSame(400, $save(['procurement'=>'other'] + $member));
        self::assertSame(201, $save($member));
        self::assertSame('on_request', $db->fetchOne('SELECT procurement FROM unit_amenity_catalog WHERE id=2'));
        self::assertSame(400, $save(['revision'=>1,'active'=>false] + $category, 1));
        foreach ([103,104,141,142] as $id) {
            $db->insert('unit_amenity_catalog', ['id'=>$id,'kind'=>'item','en'=>"Member $id",'es'=>"ES $id",
                'settings'=>json_encode($rule),'category_id'=>1,'active'=>1,'revision'=>1,'group_id'=>99]);
        }
        self::assertSame(400, $save(['revision'=>1,'group_id'=>null] + $member, 103));
        self::assertSame(200, $save(['revision'=>1,'group_id'=>1,'en'=>'Renamed','es'=>'Otro','procurement'=>'standard'] + $member, 103));
        self::assertSame(99, $db->fetchOne('SELECT group_id FROM unit_amenity_catalog WHERE id=103'));
        $rows = json_decode($controller->catalog($db)->getContent(), true)['rows'];
        $links = array_column($rows, 'group_id', 'en');
        self::assertNull($links['Curtains']);
        self::assertSame([1,1,2,2], [$links['Renamed'],$links['Member 104'],$links['Member 141'],$links['Member 142']]);
        $groups = array_column(array_filter($rows, fn ($r) => $r['kind']==='group'), 'settings','id');
        self::assertSame([1,2], array_keys($groups));
        self::assertSame(['bedroom','studio','living'], $groups[1]['rooms']);
        self::assertSame(['living'], $groups[2]['rooms']);
        foreach ($groups as $settings) {
            self::assertSame('essential', $settings['classification']);
            self::assertSame('room', $settings['basis']);
            self::assertSame(1, $settings['qty']);
        }
    }

    public function testAdminCatalogAndRevisionProtection(): void
    {
        $controller = new UnitAmenityController();
        $guard = (new \ReflectionClass($controller))->getAttributes(IsGranted::class);
        self::assertSame(['ROLE_ADMIN'], $guard[0]->getArguments());
        $db = $this->database();
        $save = fn ($data, $id = null) => $controller->save($db, Request::create('/', $id ? 'PUT' : 'POST',
            [], [], [], [], json_encode($data)), $id)->getStatusCode();
        $category = ['kind'=>'category','active'=>true,'en'=>'Bedding','es'=>'Ropa de cama'];
        self::assertSame(201, $save($category));
        self::assertSame(409, $save($category));
        $edit = ['revision'=>1,'en'=>'Bed linen'] + $category;
        self::assertSame(200, $save($edit, 1));
        self::assertSame(409, $save($edit, 1));
        $row = json_decode($controller->catalog($db)->getContent(), true)['rows'][0];
        self::assertSame(1, $row['id']);
        self::assertSame('Bed linen', $row['en']);
        self::assertSame(2, $row['revision']);
    }
}

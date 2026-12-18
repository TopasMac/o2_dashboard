<?php

declare(strict_types=1);

namespace App\Tests\Controller;

use App\Controller\Api\MyTaskController;
use App\Entity\{MyTask, User};
use App\Service\MyTaskStore;
use Doctrine\DBAL\{Connection, DriverManager};
use Doctrine\ORM\{EntityManager, ORMSetup, Tools\SchemaTool};
use PHPUnit\Framework\TestCase;
use Symfony\Component\Clock\MockClock;
use Symfony\Component\HttpFoundation\{JsonResponse, Request};
use Symfony\Component\Security\Core\Exception\AccessDeniedException;

final class MyTaskControllerTest extends TestCase
{
    private Connection $db;
    private MyTaskController $api;
    private MockClock $clock;
    private User $admin;
    private User $other;

    protected function setUp(): void
    {
        $this->db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $this->db->executeStatement('PRAGMA foreign_keys = ON');
        $this->db->executeStatement('CREATE TABLE user (id INTEGER PRIMARY KEY)');
        $this->db->executeStatement('INSERT INTO user VALUES (1),(2),(3)');
        $this->db->executeStatement('CREATE TABLE unit (id INTEGER PRIMARY KEY, unit_name TEXT, status TEXT, date_ended TEXT)');
        $this->db->executeStatement("INSERT INTO unit VALUES (7,'Synthetic','Active',NULL),(8,'Retired','Inactive',NULL)");
        $em = new EntityManager($this->db, ORMSetup::createAttributeMetadataConfiguration([dirname(__DIR__, 2).'/src/Entity'], true));
        (new SchemaTool($em))->createSchema([$em->getClassMetadata(MyTask::class)]);
        $this->clock = new MockClock('2026-12-18 04:59:00 UTC');
        $this->api = new MyTaskController(new MyTaskStore($this->db, $this->clock));
        $this->admin = $this->user(1);
        $this->other = $this->user(2);
    }

    private function user(int $id, string $role = 'ROLE_ADMIN'): User
    {
        $user = (new User())->setRoles([$role]);
        (new \ReflectionProperty(User::class, 'id'))->setValue($user, $id);
        return $user;
    }

    private function body(array $input): Request
    {
        return Request::create('/', 'POST', content: json_encode($input, JSON_THROW_ON_ERROR));
    }

    private function data(JsonResponse $response, int $status = 200): array
    {
        self::assertSame($status, $response->getStatusCode(), $response->getContent());
        self::assertTrue($response->headers->hasCacheControlDirective('no-store'));
        return json_decode($response->getContent(), true, flags: JSON_THROW_ON_ERROR);
    }

    private function create(array $fields = []): array
    {
        return $this->data($this->api->create($this->body($fields + ['title'=>'Follow up']), $this->admin), 201);
    }

    public function testPersonalOwnershipAndNoAssignment(): void
    {
        $task = $this->create();
        self::assertSame('MT00001', $task['code']);
        self::assertSame('pending', $task['status']);
        self::assertSame(1, $this->db->fetchOne('SELECT COUNT(*) FROM my_task WHERE assigned_to_id=1 AND created_by_id=1'));
        $list = $this->data($this->api->index(new Request(), $this->other));
        self::assertSame(0, $list['total']);
        self::assertSame(0, $list['counts']['open']);
        $this->data($this->api->show(1, $this->other), 404);
        $this->data($this->api->update(1, $this->body(['status'=>'cancelled']), $this->other), 404);
        $this->data($this->api->update(1, $this->body(['assigned_to_id'=>2]), $this->admin), 422);
        self::assertSame($task, $this->data($this->api->show(1, $this->admin)));
    }

    public function testManagerCannotReadTasks(): void
    {
        $this->expectException(AccessDeniedException::class);
        $this->api->index(new Request(), $this->user(3, 'ROLE_MANAGER'));
    }

    public function testAssociationAndTextChanges(): void
    {
        $task = $this->create(['description'=>'Details', 'notes'=>"a\nb", 'association'=>['type'=>'unit','unit_id'=>7]]);
        self::assertSame('Synthetic', $task['unit_name']);
        self::assertSame("a\nb", $task['notes']);
        $this->db->update('unit', ['status'=>'Inactive'], ['id'=>7]);
        $this->data($this->api->update(1, $this->body(['notes'=>null]), $this->admin));
        foreach ([8,99] as $id) {
            $this->data($this->api->update(1, $this->body(['association'=>['type'=>'unit','unit_id'=>$id]]), $this->admin), 422);
        }
        $task = $this->data($this->api->update(1, $this->body(['association'=>['type'=>'hausin']]), $this->admin));
        self::assertSame(['type'=>'hausin'], $task['association']);
        self::assertNull($task['unit_name']);
        self::assertNull($task['notes']);
        self::assertSame('Details', $task['description']);
    }

    public function testCancunMidnightCompletionAndReopen(): void
    {
        self::assertFalse($this->create(['due_date'=>'2026-12-17'])['overdue']);
        $this->clock->sleep(60);
        self::assertTrue($this->data($this->api->show(1, $this->admin))['overdue']);
        $change = fn(string $status) => $this->data($this->api->update(1, $this->body(['status'=>$status]), $this->admin));
        $done = $change('completed');
        self::assertFalse($done['overdue']);
        self::assertSame('2026-12-18T05:00:00Z', $done['completed_at']);
        $this->clock->sleep(60);
        self::assertSame($done['completed_at'], $change('completed')['completed_at']);
        self::assertNull($change('pending')['completed_at']);
        self::assertTrue($change('in_progress')['overdue']);
        self::assertFalse($change('cancelled')['overdue']);
        self::assertSame(0, $this->data($this->api->index(new Request(), $this->admin))['total']);
    }

    public function testListCountsFiltersAndPagination(): void
    {
        $this->create(['description'=>'Sales 50%', 'priority'=>'high','association'=>['type'=>'housekeepers']]);
        foreach (['2026-12-18','2026-12-17','2026-12-16'] as $date) {
            $this->create(['due_date'=>$date]);
        }
        $list = fn(array $query) => $this->data($this->api->index(new Request($query), $this->admin));
        foreach (['completed', 'cancelled'] as $status) {
            $closed = $this->create(['due_date'=>'2026-12-01']);
            $this->data($this->api->update($closed['id'], $this->body(['status'=>$status]), $this->admin));
        }
        self::assertSame([4,3,2,1,5,6], array_column($list(['view'=>'all'])['items'], 'id'));
        $all = $list([]);
        self::assertSame([4,3,2,1], array_column($all['items'], 'id'));
        self::assertSame(['open'=>4,'overdue'=>1,'today'=>1,'upcoming'=>1,'no_due_date'=>1], $all['counts']);
        self::assertSame(2, $list(['page'=>'2','limit'=>'2'])['items'][0]['id']);
        foreach ([['q'=>'mt00001'],['q'=>'50%'],['priority'=>'high'],['association'=>'housekeepers'],['view'=>'no_due_date']] as $query) {
            self::assertSame([1], array_column($list($query)['items'], 'id'));
        }
        self::assertSame(0, $list(['q'=>'_'])['total']);
        $this->data($this->api->index(new Request(['assigned_to_id'=>'1']), $this->admin), 400);
        $this->data($this->api->create(Request::create('/', 'POST', content:'{'), $this->admin), 400);
    }
}

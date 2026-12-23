<?php

declare(strict_types=1);

namespace App\Tests\Controller;

use App\Controller\Api\MyTaskController;
use App\Entity\{MyTask, MyTaskActivity, MyTaskNoteRevision, User};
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
        (new SchemaTool($em))->createSchema([$em->getClassMetadata(MyTask::class), $em->getClassMetadata(MyTaskActivity::class), $em->getClassMetadata(MyTaskNoteRevision::class)]);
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

    public function testMonthlyCatchUpAndUndo(): void
    {
        $this->clock->modify('2027-03-08 12:00:00 UTC');
        $task = $this->create(['due_date'=>'2027-02-03','repeat_rule'=>'monthly','notes'=>'February',
            'priority'=>'high','description'=>'Monthly bill','association'=>['type'=>'hausin']]);
        $patch = fn(int $id, array $fields) => $this->data($this->api->update($id, $this->body($fields), $this->admin));
        $open = fn() => $this->data($this->api->index(new Request(), $this->admin))['items'];
        self::assertSame('2027-03-03', $task['next_date']);
        $moved = $patch(1, ['due_date'=>'2027-02-10','status'=>'waiting']);
        self::assertSame('2027-02-03', $moved['scheduled_date']);
        self::assertSame('2027-03-03', $moved['next_date']);
        self::assertSame([1], array_column($open(), 'id'));
        $patch(1, ['status'=>'completed','title'=>'Pay bill']);
        $patch(1, ['status'=>'completed']);
        self::assertCount(1, $open());
        $march = $open()[0];
        self::assertSame('2027-03-03', $march['due_date']);
        self::assertTrue($march['overdue']);
        self::assertSame('pending', $march['status']);
        self::assertSame('Pay bill', $march['title']);
        self::assertSame('high', $march['priority']);
        self::assertSame('Monthly bill', $march['description']);
        self::assertSame(['type'=>'hausin'], $march['association']);
        self::assertNull($march['notes']);
        self::assertSame([], $this->data($this->api->show(2, $this->admin))['activity']);
        $this->data($this->api->show(2, $this->other), 404);
        $patch(1, ['status'=>'waiting']);
        self::assertSame([1], array_column($open(), 'id'));
        $this->data($this->api->show(2, $this->admin), 404);
        $this->data($this->api->update(2, $this->body(['title'=>'Stale']), $this->admin), 404);
        $patch(1, ['status'=>'completed']);
        self::assertSame([2], array_column($open(), 'id'));
        $patch(2, ['notes'=>'March']);
        $this->data($this->api->update(1, $this->body(['status'=>'pending']), $this->admin), 409);
        $patch(2, ['status'=>'completed']);
        self::assertSame(['2027-04-03'], array_column($open(), 'due_date'));
        $this->data($this->api->update(1, $this->body(['status'=>'pending']), $this->admin), 409);
    }

    public function testRecurrenceRulesAndCancellation(): void
    {
        foreach (['daily','weekly','monthly','yearly'] as $rule) {
            $this->data($this->api->create($this->body(['title'=>'Missing date','repeat_rule'=>$rule]), $this->admin), 422);
        }
        $task = $this->create(['due_date'=>'2027-01-31','repeat_rule'=>'monthly']);
        self::assertSame('2027-02-28', $task['next_date']);
        $patch = fn(int $id, array $fields, int $code = 200) => $this->data($this->api->update($id, $this->body($fields), $this->admin), $code);
        $patch(1, ['status'=>'cancelled'], 422);
        $patch(1, ['status'=>'cancelled','cancel_repeat'=>'skip']);
        $feb = $this->data($this->api->show(2, $this->admin));
        self::assertSame('2027-03-31', $feb['next_date']);
        $patch(2, ['due_date'=>null], 422);
        $patch(2, ['status'=>'cancelled','cancel_repeat'=>'stop']);
        self::assertSame(0, $this->data($this->api->index(new Request(), $this->admin))['total']);
        $this->create(['due_date'=>'2028-02-29']);
        self::assertSame('2029-02-28', $patch(3, ['repeat_rule'=>'yearly'])['next_date']);
        self::assertSame('2028-03-07', $patch(3, ['repeat_rule'=>'weekly'])['next_date']);
        self::assertSame('2028-03-01', $patch(3, ['repeat_rule'=>'daily'])['next_date']);
        self::assertNull($patch(3, ['repeat_rule'=>'never'])['next_date']);
        $patch(3, ['status'=>'completed']);
        self::assertSame(3, $this->db->fetchOne('SELECT COUNT(*) FROM my_task'));
        $patch(3, ['previous_task_id'=>1], 422);
        $patch(3, ['repeat_rule'=>'hourly'], 422);
    }

    public function testFailedSuccessorInsertLeavesTaskAndHistoryUnchanged(): void
    {
        $before = $this->create(['due_date'=>'2027-03-03','repeat_rule'=>'monthly']);
        $this->db->executeStatement("CREATE TRIGGER reject_successor BEFORE INSERT ON my_task
            BEGIN SELECT RAISE(ABORT, 'synthetic successor failure'); END");
        try {
            $this->api->update(1, $this->body(['status'=>'completed','notes'=>'Paid']), $this->admin);
            self::fail('Expected a rejected successor.');
        } catch (\Doctrine\DBAL\Exception $e) {
            self::assertStringContainsString('synthetic successor failure', $e->getMessage());
        }
        self::assertSame($before, $this->data($this->api->show(1, $this->admin)));
    }

    public function testEarlyCompletionAndLeapYearRecovery(): void
    {
        $this->create(['due_date'=>'2028-02-29','repeat_rule'=>'yearly']);
        foreach ([2029,2030,2031,2032] as $index=>$year) {
            $this->data($this->api->update($index + 1, $this->body(['status'=>'completed']), $this->admin));
            $next = $this->data($this->api->index(new Request(), $this->admin))['items'];
            self::assertCount(1, $next);
            self::assertSame($year.($year === 2032 ? '-02-29' : '-02-28'), $next[0]['due_date']);
        }
    }

    public function testNoteRevisionIsPrivateAndDoesNotAlterTransitions(): void
    {
        $first = $this->create(['notes'=>'First']);
        $latestAt = fn() => array_column($this->data($this->api->index(new Request(), $this->admin))['items'], 'latest_note_at', 'id')[1];
        $this->clock->sleep(60);
        $task = $this->data($this->api->update(1, $this->body(['notes'=>'Typo','status'=>'waiting']), $this->admin));
        $event = $task['activity'][0];
        $id = $event['id'];
        $change = $this->body(['note'=>'Corrected','revision'=>0]);
        $this->data($this->api->note(1, $id, $change, $this->other), 404);
        $this->create();
        $this->data($this->api->note(2, $id, $change, $this->admin), 404);
        $this->data($this->api->note(1, $id, $this->body(['status'=>'pending']), $this->admin), 422);
        $this->clock->sleep(60);
        $edited = $this->data($this->api->note(1, $id, $change, $this->admin));
        self::assertSame($event['at'], $latestAt());
        self::assertSame('Corrected', $edited['notes']);
        self::assertSame($event['at'], $edited['activity'][0]['at']);
        self::assertSame($event['changes'], $edited['activity'][0]['changes']);
        $this->data($this->api->note(1, $id, $change, $this->admin), 409);
        $remove = $this->body(['note'=>null,'revision'=>$edited['activity'][0]['revision']]);
        $deleted = $this->data($this->api->note(1, $id, $remove, $this->admin));
        self::assertSame($first['created_at'], $latestAt());
        self::assertSame('First', $deleted['notes']);
        self::assertNull($deleted['activity'][0]['note']);
        self::assertSame($event['changes'], $deleted['activity'][0]['changes']);
        self::assertSame(['Typo','Corrected'], $this->db->fetchFirstColumn('SELECT previous_note FROM my_task_note_revision ORDER BY id'));
        foreach (['Typo', 'Corrected'] as $q) {
            self::assertSame(0, $this->data($this->api->index(new Request(['q'=>$q]), $this->admin))['total']);
        }
        $this->data($this->api->note(1, $id, $remove, $this->admin), 404);
    }

    public function testLegacyNoteCanBeEditedAndNoteOnlyEntriesDisappearOnDeletion(): void
    {
        $this->db->insert('my_task', ['created_by_id'=>1,'assigned_to_id'=>1,'title'=>'Old','notes'=>'Legacy',
            'created_at'=>'2026-01-01 00:00:00','updated_at'=>'2026-11-01 00:00:00','status'=>'pending']);
        $edit = $this->body(['note'=>'New text','revision'=>0]);
        $task = $this->data($this->api->note(1, 0, $edit, $this->admin));
        $legacy = $task['activity'][0];
        self::assertNull($legacy['at']);
        self::assertSame('New text', $legacy['note']);
        $this->data($this->api->note(1, 0, $edit, $this->admin), 404);
        $task = $this->data($this->api->update(1, $this->body(['notes'=>'Later']), $this->admin));
        $later = $task['activity'][0];
        foreach ([$legacy, $later] as $event) {
            $task = $this->data($this->api->note(1, $event['id'],
                $this->body(['revision'=>$event['revision'],'note'=>null]), $this->admin));
            self::assertSame($event === $legacy ? 'Later' : null, $task['notes']);
        }
        self::assertSame([], $task['activity']);
    }

    public function testActivityIgnoresCreationAndSchedulingIncludingOlderEvents(): void
    {
        $task = $this->create(['due_date'=>'2026-12-18']);
        self::assertSame([], $task['activity']);
        $this->data($this->api->update(1, $this->body(['due_date'=>null,'priority'=>'high']), $this->admin));
        self::assertSame(0, $this->db->fetchOne('SELECT COUNT(*) FROM my_task_activity'));
        foreach ([['created',null,['status'=>[null,'pending']]], ['updated',null,['due_date'=>[null,'2026-12-18']]],
            ['updated','Saved note',['due_date'=>['2026-12-18',null]]]] as [$kind,$note,$changes]) {
            $this->db->insert('my_task_activity', ['task_id'=>1,'kind'=>$kind,'note'=>$note,
                'changes'=>json_encode($changes),'recorded_at'=>'2026-12-18 04:59:00']);
        }
        $activity = $this->data($this->api->show(1, $this->admin))['activity'];
        self::assertCount(1, $activity);
        self::assertSame('Saved note', $activity[0]['note']);
        self::assertSame([], $activity[0]['changes']);
    }

    public function testActivityGroupedScopedAndTimed(): void
    {
        $task = $this->create(['notes'=>'Original', 'due_date'=>'2026-12-18']);
        self::assertSame('Original', $task['activity'][0]['note']);
        self::assertSame([], $task['activity'][0]['changes']);
        $patch = fn(array $fields) => $this->data($this->api->update(1, $this->body($fields), $this->admin));
        $this->clock->sleep(60);
        $task = $patch(['status'=>'waiting', 'due_date'=>null, 'notes'=>'Sent message']);
        self::assertCount(2, $task['activity']);
        $entry = $task['activity'][0];
        self::assertSame('Sent message', $entry['note']);
        self::assertSame(['pending','waiting'], $entry['changes']['status']);
        self::assertArrayNotHasKey('due_date', $entry['changes']);
        self::assertSame('2026-12-18T05:00:00Z', $entry['at']);
        self::assertCount(2, $patch(['status'=>'waiting','due_date'=>null])['activity']);
        $this->clock->sleep(120);
        $patch(['notes'=>'Reminder']);
        $patch(['status'=>'completed']);
        $task = $patch(['status'=>'waiting']);
        self::assertSame(['completed','waiting'], $task['activity'][0]['changes']['status']);
        self::assertSame(120, $task['status_seconds']['waiting']);
        self::assertArrayNotHasKey('pending', $task['status_seconds']);
        self::assertSame('Reminder', $task['activity'][2]['note']);
        $this->data($this->api->show(1, $this->other), 404);
        $search = new Request(['q'=>'Original']);
        self::assertSame(0, $this->data($this->api->index($search, $this->other))['total']);
        $list = $this->data($this->api->index($search, $this->admin));
        self::assertSame(1, $list['total']);
        self::assertArrayNotHasKey('activity', $list['items'][0]);
    }

    public function testFailedUpdateRollsBackActivity(): void
    {
        $before = $this->create(['notes'=>'Before']);
        $this->db->executeStatement("CREATE TRIGGER fail_update BEFORE UPDATE ON my_task
            BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
        try {
            $this->api->update(1, $this->body(['status'=>'waiting', 'notes'=>'After']), $this->admin);
            self::fail('Expected the synthetic task update failure.');
        } catch (\Doctrine\DBAL\Exception $e) {
            self::assertStringContainsString('synthetic failure', $e->getMessage());
        }
        self::assertSame($before, $this->data($this->api->show(1, $this->admin)));
    }

    public function testLegacyNoteAndUnknownStatusStartArePreserved(): void
    {
        $this->db->insert('my_task', ['created_by_id'=>1,'assigned_to_id'=>1,'title'=>'Old','notes'=>'Legacy',
            'created_at'=>'2026-01-01 00:00:00','updated_at'=>'2026-11-01 00:00:00','status'=>'in_progress']);
        $before = $this->data($this->api->show(1, $this->admin));
        self::assertNull($before['activity'][0]['at']);
        self::assertSame([], $before['status_seconds']);
        $after = $this->data($this->api->update(1, $this->body(['notes'=>'New']), $this->admin));
        self::assertSame('Legacy', $after['activity'][1]['note']);
        self::assertNull($after['activity'][1]['at']);
        self::assertCount(2, $after['activity']);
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
        foreach (['open', 'overdue', 'today', 'ongoing'] as $view) {
            $list = $this->data($this->api->index(new Request(['view'=>$view]), $this->admin));
            self::assertSame([], $list['items']);
            self::assertSame(0, $list['counts']['open']);
        }
        self::assertSame('2026-12-18T05:00:00Z', $done['completed_at']);
        $this->clock->sleep(60);
        self::assertSame($done['completed_at'], $change('completed')['completed_at']);
        self::assertNull($change('pending')['completed_at']);
        self::assertSame(1, $this->data($this->api->index(new Request(['view'=>'overdue']), $this->admin))['total']);
        self::assertTrue($change('in_progress')['overdue']);
        self::assertTrue($change('waiting')['overdue']);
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
        self::assertSame(['open'=>4,'overdue'=>1,'today'=>1,'upcoming'=>1,'ongoing'=>0,'backlog'=>1,'no_due_date'=>1], $all['counts']);
        self::assertSame(2, $list(['page'=>'2','limit'=>'2'])['items'][0]['id']);
        foreach ([['q'=>'mt00001'],['q'=>'50%'],['priority'=>'high'],['association'=>'housekeepers'],['view'=>'no_due_date']] as $query) {
            self::assertSame([1], array_column($list($query)['items'], 'id'));
        }
        self::assertSame(1, $list(['view'=>'backlog'])['total']);
        foreach ([1=>'in_progress', 4=>'waiting'] as $id => $status) {
            $this->data($this->api->update($id, $this->body(['status'=>$status]), $this->admin));
        }
        $ongoing = $list(['view'=>'ongoing']);
        self::assertSame([4,1], array_column($ongoing['items'], 'id'));
        self::assertSame(2, $ongoing['counts']['ongoing']);
        self::assertSame(0, $ongoing['counts']['backlog']);
        self::assertSame(0, $list(['view'=>'backlog'])['total']);
        self::assertSame(1, $list(['view'=>'no_due_date'])['total']);
        self::assertSame(0, $list(['q'=>'_'])['total']);
        $this->data($this->api->index(new Request(['assigned_to_id'=>'1']), $this->admin), 400);
        $this->data($this->api->create(Request::create('/', 'POST', content:'{'), $this->admin), 400);
    }
}

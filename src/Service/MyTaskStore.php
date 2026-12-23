<?php

declare(strict_types=1);

namespace App\Service;

use App\Entity\User;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Platforms\AbstractMySQLPlatform;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\Security\Core\Exception\AccessDeniedException;

final class MyTaskStore
{
    private const ONGOING = "t.status IN ('in_progress','waiting')";
    private const BACKLOG = "t.status = 'pending' AND t.due_date IS NULL";
    private const VISIBLE = "(t.generation_state IS NULL OR t.generation_state <> 'held')";
    private const OPEN = "t.status IN ('pending','in_progress','waiting')";

    public function __construct(private Connection $db, private ClockInterface $clock) {}

    private function owner(User $user): int
    {
        if (!$user->isEnabled() || !$user->getId() || !in_array('ROLE_ADMIN', $user->getRoles(), true)) {
            throw new AccessDeniedException();
        }

        return $user->getId();
    }

    private function today(): string
    {
        return $this->clock->now()->setTimezone(new \DateTimeZone('America/Cancun'))->format('Y-m-d');
    }

    private function timestamp(): string
    {
        return $this->clock->now()->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    }

    public function create(User $user, array $input): array
    {
        $owner = $this->owner($user);
        $fields = MyTaskRecurrence::configure($this->columns(MyTaskInput::create($input)));
        return $this->db->transactional(function () use ($user, $owner, $fields) {
            $now = $this->timestamp();
            $this->db->insert('my_task', $fields + [
                'created_by_id' => $owner, 'assigned_to_id' => $owner,
                'created_at' => $now, 'updated_at' => $now,
            ]);
            $id = (int) $this->db->lastInsertId();
            if ($fields['notes'] !== null && trim($fields['notes']) !== '') {
                $this->record($id, 'updated', $now, $fields['notes'], []);
            }

            return $this->find($user, $id);
        });
    }

    public function update(User $user, int $id, array $input): ?array
    {
        $owner = $this->owner($user);
        return $this->db->transactional(function () use ($user, $owner, $id, $input) {
            // Serialize concurrent desktop and mobile status changes.
            $lock = $this->db->getDatabasePlatform() instanceof AbstractMySQLPlatform ? ' FOR UPDATE' : '';
            $row = $this->db->fetchAssociative(
                'SELECT t.* FROM my_task t WHERE t.id = ? AND t.assigned_to_id = ? AND '.self::VISIBLE.$lock,
                [$id, $owner]
            );
            if (!$row) {
                return null;
            }

            $fields = $this->columns(MyTaskInput::update($input), (int) $row['unit_id']);
            $fields = MyTaskRecurrence::configure($fields, $row);
            $fields['updated_at'] = $this->timestamp();
            if ($row['generation_state'] === 'fresh') {
                $fields['generation_state'] = null;
            }
            $changes = [];
            if (isset($fields['status']) && $fields['status'] !== $row['status']) {
                $fields['completed_at'] = $fields['status'] === 'completed' ? $fields['updated_at'] : null;
                $changes['status'] = [$row['status'], $fields['status']];
            }
            $note = $fields['notes'] ?? null;
            // Snapshot an undated legacy note before the first tracked edit or explicit clearing.
            if ($row['notes'] !== null && ($changes || array_key_exists('notes', $fields))
                && !$this->db->fetchOne('SELECT 1 FROM my_task_activity WHERE task_id = ? LIMIT 1', [$id])) {
                $this->record($id, 'legacy', null, $row['notes'], []);
            }
            if ($changes || $note !== null) {
                $this->record($id, 'updated', $fields['updated_at'], $note, $changes);
            }
            if ($changes && $row['repeat_rule']) {
                $this->transitionSeries($fields + $row, $row['status'], $lock);
            }
            $this->db->update('my_task', $fields, ['id' => $id, 'assigned_to_id' => $owner]);

            return $this->find($user, $id);
        });
    }

    // Called inside the owner-scoped update transaction, with the predecessor locked.
    private function transitionSeries(array $task, string $before, string $lock): void
    {
        $closed = ['completed', 'cancelled'];
        $wasClosed = in_array($before, $closed, true);
        if ($wasClosed === in_array($task['status'], $closed, true)) {
            return;
        }
        $owner = $task['assigned_to_id'];
        $child = $this->db->fetchAssociative(
            'SELECT id, generation_state FROM my_task WHERE previous_task_id = ? AND assigned_to_id = ?'.$lock,
            [$task['id'], $owner]
        );
        if ($wasClosed) {
            if (!$child) {
                return;
            }
            if ($child['generation_state'] !== 'fresh') {
                throw new \DomainException('The next occurrence already has changes. Reopening would duplicate work.');
            }
            // Undo reserves the unused ID for re-completion. Never delete or overwrite user work.
            $this->db->update('my_task', ['generation_state'=>'held', 'status'=>'cancelled'],
                ['id'=>$child['id'], 'assigned_to_id'=>$owner]);
            return;
        }
        if (!$task['repeat_rule']) {
            return;
        }
        $date = MyTaskRecurrence::next($task);
        $copy = array_intersect_key($task, array_flip([
            'title','description','priority','association_type','unit_id','repeat_rule','repeat_anchor',
        ]));
        $values = $copy + [
            'assigned_to_id'=>$owner, 'created_by_id'=>$owner, 'previous_task_id'=>$task['id'],
            'due_date'=>$date, 'scheduled_date'=>$date, 'status'=>'pending', 'generation_state'=>'fresh',
            'created_at'=>$task['updated_at'], 'updated_at'=>$task['updated_at'],
        ];
        if (!$child) {
            $this->db->insert('my_task', $values);
        } elseif ($child['generation_state'] === 'held') {
            $this->db->update('my_task', $values, ['id'=>$child['id'], 'assigned_to_id'=>$owner]);
        } else {
            throw new \DomainException('This task already has a next occurrence.');
        }
    }

    public function reviseNote(User $user, int $id, int $entry, int $revision, ?string $note): ?array
    {
        $owner = $this->owner($user);
        return $this->db->transactional(function () use ($user, $owner, $id, $entry, $revision, $note) {
            $lock = $this->db->getDatabasePlatform() instanceof AbstractMySQLPlatform ? ' FOR UPDATE' : '';
            $task = $this->db->fetchAssociative(
                'SELECT t.notes FROM my_task t WHERE t.id = ? AND t.assigned_to_id = ? AND '.self::VISIBLE.$lock, [$id, $owner]
            );
            if (!$task) {
                return null;
            }

            // Virtual legacy entries acquire an ID only on the first write.
            if ($entry === 0) {
                if ($task['notes'] === null || $this->db->fetchOne('SELECT 1 FROM my_task_activity WHERE task_id = ? LIMIT 1', [$id])) {
                    return null;
                }
                $this->record($id, 'legacy', null, $task['notes'], []);
                $entry = (int) $this->db->lastInsertId();
            }
            $original = $this->db->fetchOne(
                'SELECT note FROM my_task_activity WHERE task_id = ? AND id = ? AND note IS NOT NULL', [$id, $entry]
            );
            if ($original === false) {
                return null;
            }
            $current = $this->db->fetchOne('SELECT MAX(id) FROM my_task_note_revision WHERE activity_id = ?', [$entry]);
            if ((int) $current !== $revision) {
                throw new \DomainException('This note changed. Reopen the task to review the latest version.');
            }
            $text = $note === null ? null : trim($note);
            if ($original !== $text) {
                $now = $this->timestamp();
                $this->db->insert('my_task_note_revision', [
                    'activity_id'=>$entry, 'previous_note'=>$original, 'changed_at'=>$now,
                ]);
                $this->db->update('my_task_activity', ['note'=>$text], ['id'=>$entry, 'task_id'=>$id]);
                $latest = $this->db->fetchOne(
                    'SELECT note FROM my_task_activity WHERE task_id = ? AND note IS NOT NULL ORDER BY id DESC LIMIT 1', [$id]
                );
                $this->db->update('my_task', ['notes'=>$latest === false ? null : $latest, 'updated_at'=>$now],
                    ['id'=>$id, 'assigned_to_id'=>$owner]);
            }

            return $this->find($user, $id);
        });
    }

    private function columns(array $validated, int $previousUnit = 0): array
    {
        if (array_key_exists('association', $validated)) {
            $link = $validated['association'];
            unset($validated['association']);
            $validated['association_type'] = $link['type'] ?? null;
            $unit = $validated['unit_id'] = $link['unit_id'] ?? null;
            // Same active lifecycle as UnitListService. Retain an existing historic unit.
            if ($unit && $unit !== $previousUnit && !$this->db->fetchOne(
                "SELECT 1 FROM unit WHERE id = ? AND date_ended IS NULL
                 AND LOWER(COALESCE(status,'')) NOT IN ('inactive','onboarding','alor','internal')",
                [$unit]
            )) {
                throw new \InvalidArgumentException('Select an active unit.');
            }
        }

        return $validated;
    }

    public function find(User $user, int $id): ?array
    {
        $row = $this->db->fetchAssociative(
            'SELECT t.*, u.unit_name FROM my_task t LEFT JOIN unit u ON u.id = t.unit_id
             WHERE t.assigned_to_id = ? AND t.id = ? AND '.self::VISIBLE, [$this->owner($user), $id]
        );

        if (!$row) {
            return null;
        }

        $task = $this->present($row, $this->today());
        $events = $this->db->fetchAllAssociative(
            'SELECT a.id, a.kind, a.recorded_at, a.note, a.changes,
                (SELECT MAX(r.id) FROM my_task_note_revision r WHERE r.activity_id = a.id) AS revision
             FROM my_task_activity a
             JOIN my_task t ON t.id = a.task_id WHERE t.assigned_to_id = ? AND a.task_id = ? ORDER BY a.id DESC',
            [$this->owner($user), $id]
        );
        $activity = [];
        $seconds = [];
        $end = $this->clock->now()->getTimestamp();
        foreach ($events as $event) {
            $changes = json_decode($event['changes'], true, flags: JSON_THROW_ON_ERROR);
            $at = $event['recorded_at'] ? str_replace(' ', 'T', $event['recorded_at']).'Z' : null;
            // Older entries may include creation defaults and rescheduling metadata.
            $changes = isset($changes['status'][0]) ? ['status'=>$changes['status']] : [];
            if ($event['note'] === null && !$changes) {
                continue;
            }
            $activity[] = ['id'=>(int) $event['id'], 'revision'=>(int) $event['revision'],
                'kind'=>$event['kind'], 'at'=>$at, 'note'=>$event['note'], 'changes'=>$changes];
            if (isset($changes['status'])) {
                $status = $changes['status'][1];
                $start = (new \DateTimeImmutable($at))->getTimestamp();
                $seconds[$status] = ($seconds[$status] ?? 0) + max(0, $end - $start);
                $end = $start;
            }
        }

        // Legacy notes have no reliable timestamp.
        if (!$events && $task['notes'] !== null) {
            $activity[] = ['id'=>0, 'revision'=>0, 'kind'=>'legacy', 'at'=>null, 'note'=>$task['notes'], 'changes'=>[]];
        }
        return $task + ['activity'=>$activity, 'status_seconds'=>$seconds];
    }

    private function record(int $id, string $kind, ?string $at, ?string $note, array $changes): void
    {
        $this->db->insert('my_task_activity', [
            'task_id'=>$id, 'kind'=>$kind, 'recorded_at'=>$at, 'note'=>$note,
            'changes'=>json_encode($changes, JSON_THROW_ON_ERROR),
        ]);
    }

    public function listing(User $user, array $filters): array
    {
        $owner = $this->owner($user);
        $today = $this->today();
        $view = $filters['view'] ?? 'open';
        $page = $filters['page'] ?? '1';
        $limit = $filters['limit'] ?? '25';
        $q = $filters['q'] ?? '';
        $link = $filters['association'] ?? '';
        if (array_diff(array_keys($filters), ['view','page','limit','q','association','priority','status'])
            || array_filter($filters, static fn($v) => !is_string($v))
            || !preg_match('/^[1-9][0-9]{0,5}$/D', $page)
            || !preg_match('/^[1-9][0-9]{0,2}$/D', $limit) || (int) $limit > 100
            || mb_strlen($q) > 500) {
            throw new \InvalidArgumentException('Invalid task filters or pagination.');
        }

        $query = $this->db->createQueryBuilder()->from('my_task', 't')
            ->where('t.assigned_to_id = :owner')->andWhere(self::VISIBLE)->setParameter('owner', $owner);
        $open = self::OPEN;
        $counts = (clone $query)->select(
            'COUNT(*) AS open_count',
            'COUNT(CASE WHEN '.self::ONGOING.' THEN 1 END) AS ongoing',
            'COUNT(CASE WHEN '.self::BACKLOG.' THEN 1 END) AS backlog',
            'COUNT(*) - COUNT(t.due_date) AS no_due_date',
            'COUNT(CASE WHEN t.due_date < :past THEN 1 END) AS overdue',
            'COUNT(CASE WHEN t.due_date = :present THEN 1 END) AS today',
            'COUNT(CASE WHEN t.due_date > :future THEN 1 END) AS upcoming'
        )->andWhere($open)->setParameter('past', $today)->setParameter('present', $today)
            ->setParameter('future', $today)->fetchAssociative();

        $query->andWhere(match ($view) {
            'all' => '1 = 1',
            'open' => $open,
            'ongoing' => self::ONGOING,
            'backlog' => self::BACKLOG,
            'overdue' => $open.' AND t.due_date < :today',
            'today' => $open.' AND t.due_date = :today',
            'upcoming' => $open.' AND t.due_date > :today',
            'no_due_date' => $open.' AND t.due_date IS NULL',
            'completed', 'cancelled' => 't.status = :closed',
            default => throw new \InvalidArgumentException('Invalid task view.'),
        });
        if (in_array($view, ['overdue','today','upcoming'], true)) {
            $query->setParameter('today', $today);
        } elseif (in_array($view, ['completed','cancelled'], true)) {
            $query->setParameter('closed', $view);
        }
        foreach (['priority', 'status'] as $key) {
            if (isset($filters[$key])) {
                MyTaskInput::update([$key => $filters[$key]]);
                $query->andWhere("t.$key = :$key")->setParameter($key, $filters[$key]);
            }
        }
        if ($link === 'none') {
            $query->andWhere('t.association_type IS NULL');
        } elseif (in_array($link, ['hausin','housekeepers'], true)) {
            $query->andWhere('t.association_type = :company')->setParameter('company', $link);
        } elseif (preg_match('/^unit:([1-9][0-9]{0,9})$/D', $link, $match)) {
            $query->andWhere('t.unit_id = :unit')->setParameter('unit', $match[1]);
        } elseif ($link !== '') {
            throw new \InvalidArgumentException('Invalid task association.');
        }

        $q = trim($q);
        if ($q !== '') {
            $like = '%'.strtr($q, ['!' => '!!', '%' => '!%', '_' => '!_']).'%';
            $conditions = [];
            foreach (['title','description','notes'] as $field) {
                $conditions[] = "LOWER(t.$field) LIKE LOWER(:$field) ESCAPE '!'";
                $query->setParameter($field, $like);
            }
            $conditions[] = "EXISTS (SELECT 1 FROM my_task_activity a WHERE a.task_id = t.id AND LOWER(a.note) LIKE :history ESCAPE '!')";
            $query->setParameter('history', $like);
            if (preg_match('/^MT([0-9]{1,10})$/iD', $q, $match)) {
                $conditions[] = 't.id = :taskId';
                $query->setParameter('taskId', (int) $match[1]);
            }
            $query->andWhere('('.implode(' OR ', $conditions).')');
        }

        $total = (int) (clone $query)->select('COUNT(*)')->fetchOne();
        $rows = $query->select('t.*', 'u.unit_name')
            ->addSelect('(SELECT a.recorded_at FROM my_task_activity a
                WHERE a.task_id = t.id AND a.note IS NOT NULL ORDER BY a.id DESC LIMIT 1) AS latest_note_at')
            ->leftJoin('t', 'unit', 'u', 'u.id = t.unit_id')
            ->orderBy("CASE t.status WHEN 'completed' THEN 1 WHEN 'cancelled' THEN 2 ELSE 0 END", 'ASC')
            ->addOrderBy('CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END', 'ASC')
            ->addOrderBy('t.due_date', 'ASC')->addOrderBy('t.id', 'DESC')
            ->setFirstResult(((int) $page - 1) * (int) $limit)->setMaxResults((int) $limit)
            ->fetchAllAssociative();

        return [
            'items' => array_map(fn(array $row) => $this->present($row, $today), $rows),
            'total' => $total, 'page' => (int) $page, 'limit' => (int) $limit, 'business_date' => $today,
            'counts' => [
                'open' => (int) $counts['open_count'], 'overdue' => (int) $counts['overdue'],
                'today' => (int) $counts['today'], 'upcoming' => (int) $counts['upcoming'],
                'ongoing' => (int) $counts['ongoing'], 'backlog' => (int) $counts['backlog'],
                'no_due_date' => (int) $counts['no_due_date'],
            ],
        ];
    }

    private function present(array $row, string $today): array
    {
        $association = match ($row['association_type']) {
            null => null,
            'unit' => ['type'=>'unit', 'unit_id'=>(int) $row['unit_id']],
            default => ['type'=>$row['association_type']],
        };
        $result = [
            'id' => (int) $row['id'], 'code' => sprintf('MT%05d', $row['id']),
            'title' => $row['title'], 'description' => $row['description'], 'notes' => $row['notes'],
            'association' => $association, 'unit_name' => $row['unit_name'],
            'status' => $row['status'], 'priority' => $row['priority'], 'due_date' => $row['due_date'],
            'repeat_rule'=>$row['repeat_rule'], 'repeat_anchor'=>$row['repeat_anchor'],
            'scheduled_date'=>$row['scheduled_date'], 'next_date'=>MyTaskRecurrence::next($row),
            'overdue' => $row['due_date'] !== null && $row['due_date'] < $today
                && in_array($row['status'], ['pending','in_progress','waiting'], true),
        ];
        foreach (['created_at','updated_at','completed_at'] as $key) {
            $result[$key] = $row[$key] === null ? null : str_replace(' ', 'T', $row[$key]).'Z';
        }

        if (array_key_exists('latest_note_at', $row)) {
            $result['latest_note_at'] = $row['latest_note_at'] === null ? null : str_replace(' ', 'T', $row['latest_note_at']).'Z';
        }

        return $result;
    }
}

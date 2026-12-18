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
    private const OPEN = "t.status IN ('pending','in_progress')";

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
        $fields = $this->columns(MyTaskInput::create($input));
        $now = $this->timestamp();
        $this->db->insert('my_task', $fields + [
            'created_by_id' => $owner, 'assigned_to_id' => $owner,
            'created_at' => $now, 'updated_at' => $now,
        ]);

        return $this->find($user, (int) $this->db->lastInsertId());
    }

    public function update(User $user, int $id, array $input): ?array
    {
        $owner = $this->owner($user);
        return $this->db->transactional(function () use ($user, $owner, $id, $input) {
            // Serialize concurrent desktop and mobile status changes.
            $lock = $this->db->getDatabasePlatform() instanceof AbstractMySQLPlatform ? ' FOR UPDATE' : '';
            $row = $this->db->fetchAssociative(
                'SELECT unit_id, status FROM my_task WHERE id = ? AND assigned_to_id = ?'.$lock,
                [$id, $owner]
            );
            if (!$row) {
                return null;
            }

            $fields = $this->columns(MyTaskInput::update($input), (int) $row['unit_id']);
            $fields['updated_at'] = $this->timestamp();
            if (isset($fields['status']) && $fields['status'] !== $row['status']) {
                $fields['completed_at'] = $fields['status'] === 'completed' ? $fields['updated_at'] : null;
            }
            $this->db->update('my_task', $fields, ['id' => $id, 'assigned_to_id' => $owner]);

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
             WHERE t.assigned_to_id = ? AND t.id = ?', [$this->owner($user), $id]
        );

        return $row ? $this->present($row, $this->today()) : null;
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
            ->where('t.assigned_to_id = :owner')->setParameter('owner', $owner);
        $open = self::OPEN;
        $counts = (clone $query)->select(
            'COUNT(*) AS open_count',
            'COUNT(*) - COUNT(t.due_date) AS no_due_date',
            'COUNT(CASE WHEN t.due_date < :past THEN 1 END) AS overdue',
            'COUNT(CASE WHEN t.due_date = :present THEN 1 END) AS today',
            'COUNT(CASE WHEN t.due_date > :future THEN 1 END) AS upcoming'
        )->andWhere($open)->setParameter('past', $today)->setParameter('present', $today)
            ->setParameter('future', $today)->fetchAssociative();

        $query->andWhere(match ($view) {
            'all' => '1 = 1',
            'open' => $open,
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
            if (preg_match('/^MT([0-9]{1,10})$/iD', $q, $match)) {
                $conditions[] = 't.id = :taskId';
                $query->setParameter('taskId', (int) $match[1]);
            }
            $query->andWhere('('.implode(' OR ', $conditions).')');
        }

        $total = (int) (clone $query)->select('COUNT(*)')->fetchOne();
        $rows = $query->select('t.*', 'u.unit_name')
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
            'overdue' => $row['due_date'] !== null && $row['due_date'] < $today
                && in_array($row['status'], ['pending','in_progress'], true),
        ];
        foreach (['created_at','updated_at','completed_at'] as $key) {
            $result[$key] = $row[$key] === null ? null : str_replace(' ', 'T', $row[$key]).'Z';
        }

        return $result;
    }
}

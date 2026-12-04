<?php
namespace App\Service;

use App\Entity\{HKCleanings, ServiceJob};

final class CompletionNotification
{
    public static function suppressed(HKCleanings|ServiceJob $task): bool
    {
        $actor = $task instanceof HKCleanings ? $task->getDoneByUser() : $task->getDoneBy();
        return !$actor || $actor->isAdmin();
    }

    public static function payload(HKCleanings|ServiceJob $task, ?string $notes, string $environment): array
    {
        $cleaning = $task instanceof HKCleanings;
        $actor = $cleaning ? $task->getDoneByUser() : $task->getDoneBy();
        $employee = $cleaning ? $task->getDoneByEmployee() : $task->getProvider()?->getEmployee();
        $at = $cleaning ? $task->getCompletionRecordedAt() : $task->getDoneAt();
        $type = $cleaning ? 'cleaning' : 'service_job';
        return [
            'event_id' => $type.':'.$task->getId().':'.bin2hex(random_bytes(16)), 'event_type' => 'task.completed',
            'environment' => $environment, 'task_type' => $type, 'task_id' => $task->getId(),
            'unit_id' => $task->getUnit()?->getId(), 'unit_name' => $task->getUnit()?->getUnitName(),
            'description' => $cleaning ? $task->getCleaningType() : $task->getDescription(), 'status' => 'done',
            'done_by_employee_id' => $employee?->getId(),
            'performed_by_name' => $employee?->getShortName() ?: ($cleaning ? ($actor?->isAdmin() ? 'Admin' : null) : $task->getProvider()?->getName()),
            'done_by_user_id' => $actor?->getId(),
            'recorded_by_name' => $actor?->isAdmin() ? 'Admin' : ($actor?->getEmployee()?->getShortName() ?: $actor?->getName()),
            'done_at' => $at?->setTimezone(new \DateTimeZone('America/Cancun'))->format(DATE_ATOM),
            'completion_recorded_at' => $cleaning ? $at?->setTimezone(new \DateTimeZone('UTC'))->format(DATE_ATOM) : null,
            'worker_notes' => $cleaning ? $notes : $task->getWorkerNotes(),
        ];
    }
}

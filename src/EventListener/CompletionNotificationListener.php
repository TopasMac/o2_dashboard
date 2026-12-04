<?php
namespace App\EventListener;

use App\Entity\{HKCleanings, ServiceJob};
use App\Service\{CompletionNotification, CompletionNotificationConfig, CompletionNotificationStore};
use Doctrine\Bundle\DoctrineBundle\Attribute\AsDoctrineListener;
use Doctrine\ORM\Event\{PostUpdateEventArgs, PostPersistEventArgs};

#[AsDoctrineListener(event: 'postUpdate')]
#[AsDoctrineListener(event: 'postPersist')]
final class CompletionNotificationListener
{
    public function __construct(private CompletionNotificationConfig $config, private CompletionNotificationStore $store) {}

    public function postUpdate(PostUpdateEventArgs $event): void
    {
        $task = $event->getObject();
        if (!$task instanceof HKCleanings && !$task instanceof ServiceJob) return;
        $changes = $event->getObjectManager()->getUnitOfWork()->getEntityChangeSet($task);
        if ($task instanceof HKCleanings) {
            // Some legacy controllers flush status first and audit fields in a second flush.
            // Wait for the new authenticated audit timestamp, never snapshot the previous actor.
            if ($task->getStatus() !== 'done' || !isset($changes['completionRecordedAt']) || $changes['completionRecordedAt'][1] === null) return;
        } elseif (!isset($changes['status']) || $changes['status'][0] === 'done' || $changes['status'][1] !== 'done') return;
        $this->capture($task, $event->getObjectManager());
    }

    public function postPersist(PostPersistEventArgs $event): void
    {
        $task = $event->getObject();
        if (($task instanceof HKCleanings || $task instanceof ServiceJob) && $task->getStatus() === 'done') $this->capture($task, $event->getObjectManager());
    }

    private function capture(HKCleanings|ServiceJob $task, \Doctrine\ORM\EntityManagerInterface $em): void
    {
        if (!$this->config->enabled()) return;
        if ($task instanceof HKCleanings && !$task->getCompletionRecordedAt()) return;
        $notes = null;
        if ($task instanceof HKCleanings) {
            // Include checklist insertions from this same flush, which may not yet be in SQL.
            foreach ($em->getUnitOfWork()->getScheduledEntityInsertions() + $em->getUnitOfWork()->getScheduledEntityUpdates() as $entity) {
                if ($entity instanceof \App\Entity\HKCleaningChecklist && $entity->getCleaningId() === $task->getId()) $notes = $entity->getCleaningNotes();
            }
            if ($notes === null) $notes = $em->getConnection()->fetchOne('SELECT cleaning_notes FROM hk_cleaning_checklist WHERE cleaning_id = ? ORDER BY COALESCE(updated_at, submitted_at) DESC, id DESC LIMIT 1', [$task->getId()]) ?: null;
        }
        $suppressed = CompletionNotification::suppressed($task);
        $payload = CompletionNotification::payload($task, $notes, $this->config->payloadEnvironment());
        // Legacy/non-user completion paths have no reliable audit timestamp: suppress them.
        $this->store->record($payload, $suppressed || $payload['done_at'] === null);
    }
}

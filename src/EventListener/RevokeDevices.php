<?php

namespace App\EventListener;

use App\Entity\Employee;
use App\Entity\User;
use Doctrine\Bundle\DoctrineBundle\Attribute\AsDoctrineListener;
use Doctrine\ORM\Event\PreUpdateEventArgs;
use Doctrine\ORM\Events;

// Invalidate within the same transaction, even if access is restored before the next request.
#[AsDoctrineListener(event: Events::preUpdate)]
final class RevokeDevices
{
    public function preUpdate(PreUpdateEventArgs $event): void
    {
        $entity = $event->getObject();
        if (!$entity instanceof User && !$entity instanceof Employee) return;
        $fields = array_keys($event->getEntityChangeSet());
        $db = $event->getObjectManager()->getConnection();
        if ($entity instanceof User && array_intersect($fields, ['password', 'roles', 'isEnabled', 'email', 'employee'])) {
            $db->delete('device_session', ['user_id' => $entity->getId()]);
        }
        if ($entity instanceof Employee && array_intersect($fields, ['platformEnabled', 'area', 'status'])) {
            $db->executeStatement('DELETE FROM device_session WHERE user_id IN (SELECT id FROM user WHERE employee_id = ?)', [$entity->getId()]);
        }
    }
}

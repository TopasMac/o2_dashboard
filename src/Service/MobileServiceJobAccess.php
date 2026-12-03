<?php

namespace App\Service;

use App\Entity\ServiceJob;
use App\Entity\User;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

final class MobileServiceJobAccess
{
    public function assertActor(User $user): void
    {
        if (!$user->isEnabled()) throw new AccessDeniedHttpException();
        if ($user->isAdmin()) return;
        $employee = $user->getEmployee();
        // The first rollout is Cleaners only. Handyman permissions are a later step.
        if (!$user->isEmployee() || $user->isClient() || $user->isManager()
            || !$employee || !$employee->isPlatformEnabled()
            || strtolower(trim($employee->getStatus())) !== 'active'
            || strtolower(trim($employee->getArea())) !== 'cleaner') {
            throw new AccessDeniedHttpException('Service Job access is limited to administrators and enabled Cleaners.');
        }
    }

    public function assertJob(User $user, ServiceJob $job): void
    {
        $this->assertActor($user);
        if ($user->isAdmin()) return;
        $employeeId = $user->getEmployee()?->getId();
        $provider = $job->getProvider();
        if (!$employeeId || !$provider || !$provider->isActive() || $provider->getEmployee()?->getId() !== $employeeId) {
            throw new AccessDeniedHttpException('This Service Job is not assigned to you.');
        }
    }
}

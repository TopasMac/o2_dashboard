<?php

namespace App\Service;

use App\Entity\HKCleanings;
use App\Entity\User;

final class CleaningNoteAccess
{
    // Call only within the viewer's current cleaning city and unit scope.
    public static function canRevise(?User $user, ?string $status, ?string $reportStatus, ?int $completedBy, ?int $checklistOwner): bool
    {
        $employee = $user?->getEmployee();
        return $status === HKCleanings::STATUS_DONE && $reportStatus !== HKCleanings::REPORT_STATUS_REPORTED
            && $completedBy && $user?->getId() === $completedBy && $user->isEnabled() && $user->isEmployee()
            && $employee?->getId() && $employee->isPlatformEnabled() && strtolower(trim($employee->getStatus())) === 'active'
            && strtolower(trim($employee->getArea())) === 'cleaner'
            && ($checklistOwner === null || $checklistOwner === $employee->getId());
    }
}

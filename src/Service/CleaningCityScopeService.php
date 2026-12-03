<?php

namespace App\Service;

use App\Entity\Employee;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

final class CleaningCityScopeService
{
    public function resolve(?Employee $employee, bool $isAdmin, ?string $requestedCity): ?string
    {
        $requestedCity = $this->clean($requestedCity);

        if ($isAdmin || !$employee instanceof Employee) {
            return $requestedCity;
        }

        if ($this->normalize($employee->getArea()) !== 'CLEANER') {
            return $requestedCity;
        }

        return match ($this->normalize($employee->getCity())) {
            'PLAYA', 'PLAYA DEL CARMEN' => 'Playa del Carmen',
            'TULUM' => 'Tulum',
            'GENERAL' => $requestedCity,
            default => throw new AccessDeniedHttpException(
                'The cleaner account does not have a supported city assignment.'
            ),
        };
    }

    /** @return list<int> */
    public function excludedUnitIds(?Employee $employee, bool $isAdmin): array
    {
        if ($isAdmin || !$employee || $this->normalize($employee->getArea()) !== 'CLEANER') return [];
        return array_values(array_filter(array_map(static fn ($unit) => $unit->getId(), $employee->getCleaningExcludedUnits()->toArray()), static fn ($id) => is_int($id) && $id > 0));
    }

    public function assertCleaningAccess(?Employee $employee, bool $isAdmin, string $cleaningCity, ?int $unitId = null): void
    {
        if ($isAdmin || !$employee instanceof Employee) {
            return;
        }

        if ($this->normalize($employee->getArea()) !== 'CLEANER') {
            return;
        }

        if ($unitId !== null && in_array($unitId, $this->excludedUnitIds($employee, $isAdmin), true)) {
            throw new AccessDeniedHttpException('Cleaning access to this unit is excluded for your employee account.');
        }

        $employeeCity = $this->cityGroup($employee->getCity());
        if ($employeeCity === 'GENERAL') {
            return;
        }

        if ($employeeCity === null || $employeeCity !== $this->cityGroup($cleaningCity)) {
            throw new AccessDeniedHttpException('The cleaning is outside the cleaner account city scope.');
        }
    }

    public function assertUnitAccessRole(?Employee $employee, bool $isAdmin): void
    {
        if ($isAdmin) {
            return;
        }

        if (!$employee instanceof Employee || $this->normalize($employee->getArea()) !== 'CLEANER') {
            throw new AccessDeniedHttpException('Unit access is limited to administrators and cleaners.');
        }
    }

    private function clean(?string $value): ?string
    {
        $value = trim((string) $value);

        return $value === '' ? null : $value;
    }

    private function normalize(?string $value): string
    {
        return strtoupper(trim((string) $value));
    }

    private function cityGroup(?string $value): ?string
    {
        return match ($this->normalize($value)) {
            'PLAYA', 'PLAYA DEL CARMEN' => 'PLAYA',
            'TULUM' => 'TULUM',
            'GENERAL' => 'GENERAL',
            default => null,
        };
    }
}

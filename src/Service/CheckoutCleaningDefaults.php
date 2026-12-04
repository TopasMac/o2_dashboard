<?php

namespace App\Service;

use App\Entity\{Employee, HKCleanings};
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

/** Performer defaults for normal checkouts only; never used by Service Jobs. */
class CheckoutCleaningDefaults
{
    public function __construct(private EntityManagerInterface $em) {}

    public function resolve(HKCleanings $cleaning, ?Employee $fallback = null): ?Employee
    {
        if (!in_array(strtolower(trim($cleaning->getCleaningType())), ['checkout', 'owner'], true)) return $fallback;
        $unit = $cleaning->getUnit();
        if (!$unit) return $fallback;
        $city = $unit->getCity() ?: $cleaning->getCity();
        if ($city === 'Playa del Carmen') {
            if ($unit->getId() === 51) return null; // Admin-performed; no fictional Employee record.
            $name = 'Rosario';
        } elseif ($city === 'Tulum') {
            $name = 'Jovita';
        } else {
            return $fallback;
        }
        $matches = array_values(array_filter(
            $this->em->getRepository(Employee::class)->findBy(['city' => $city, 'area' => 'Cleaner']),
            static fn (Employee $employee) => strtolower(trim($employee->getShortName() ?: $employee->getName() ?: '')) === strtolower($name),
        ));
        if (count($matches) !== 1) {
            throw new BadRequestHttpException("Expected one Cleaner employee named {$name} in {$city}. Check the employee directory before completing this cleaning.");
        }
        return $matches[0];
    }
}

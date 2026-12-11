<?php

namespace App\Service;

use App\Entity\HKTransactions;
use App\Entity\TransactionCategory;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\HttpKernel\Exception\UnprocessableEntityHttpException;

final class ServiceJobBilling
{
    public const SHUTTLE_CATEGORY_ID = 23;

    public static function syncExpense(HKTransactions $row, EntityManagerInterface $em): void
    {
        $centre = self::costCentre($row->getCity(), HKTransactions::ALLOC_OWNERS2);
        $category = null;
        if ($row->getAllocationTarget() === HKTransactions::ALLOC_OWNERS2) {
            if ($centre === 'Owners2_General') {
                throw new UnprocessableEntityHttpException('Choose Playa or Tulum for an Owners2 allocation.');
            }
            $row->setCostCentre(self::costCentre($row->getCity(), HKTransactions::ALLOC_HOUSEKEEPERS));
            $charged = $row->getCharged();
            if ($charged !== null && (!is_numeric($charged) || (float) $charged < 0)) {
                throw new UnprocessableEntityHttpException('Charged must be zero or positive.');
            }
            if ((float) $charged > 0) {
                $category = $em->getRepository(TransactionCategory::class)->findOneBy(['name' => 'Servicios Externos', 'allowO2' => true]);
                if (!$row->getCategory() || !$category || !in_array($category->getType(), ['Both', 'Gasto'], true)) {
                    throw new UnprocessableEntityHttpException('Choose an HK category and enable Servicios Externos for O2 expenses.');
                }
            }
        }
        $row->syncOwners2Expense($centre, $category);
    }

    public static function costCentre(?string $city, string $target): string
    {
        if (!in_array($target, HKTransactions::ALLOCATION_TARGETS, true)) {
            throw new \InvalidArgumentException('Choose a valid allocation target.');
        }
        $suffix = match (strtolower(trim((string) $city))) {
            'playa', 'playa del carmen' => 'Playa',
            'tulum' => 'Tulum',
            default => 'General',
        };
        return ($target === HKTransactions::ALLOC_OWNERS2 ? 'Owners2_' : 'HK_').$suffix;
    }
}

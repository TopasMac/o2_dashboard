<?php

namespace App\Repository;

use App\Entity\AllBookings;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<AllBookings>
 *
 * @method AllBookings|null find($id, $lockMode = null, $lockVersion = null)
 * @method AllBookings|null findOneBy(array $criteria, array $orderBy = null)
 * @method AllBookings[]    findAll()
 * @method AllBookings[]    findBy(array $criteria, array $orderBy = null, $limit = null, $offset = null)
 */
class AllBookingsRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, AllBookings::class);
    }

    // The booking query uses alias b. Older cleanings sometimes have only a reservation code.
    public const CANCELLED_CLEANING_SQL = "EXISTS (
        SELECT 1 FROM hk_cleanings h
        WHERE h.unit_id = b.unit_id AND h.status = 'cancelled'
          AND h.cleaning_type = CASE WHEN LOWER(TRIM(b.guest_type)) = 'owner' THEN 'owner' ELSE 'checkout' END
          AND (h.booking_id = b.id OR (COALESCE(h.booking_id, 0) = 0 AND h.reservation_code <> ''
               AND h.reservation_code IN (b.confirmation_code, b.reservation_code)))
    )";

    public function cancelledCleaningBookingIds(array $ids): array
    {
        if (!$ids) {
            return [];
        }

        return $this->getEntityManager()->getConnection()->fetchFirstColumn(
            'SELECT b.id FROM all_bookings b WHERE b.id IN (?) AND '.self::CANCELLED_CLEANING_SQL,
            [$ids], [\Doctrine\DBAL\ArrayParameterType::INTEGER]
        );
    }
}
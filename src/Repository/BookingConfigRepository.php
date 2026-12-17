<?php

namespace App\Repository;

use App\Entity\BookingConfig;
use Doctrine\Bundle\DoctrineBundle\Repository\ServiceEntityRepository;
use Doctrine\Persistence\ManagerRegistry;

/**
 * @extends ServiceEntityRepository<BookingConfig>
 */
class BookingConfigRepository extends ServiceEntityRepository
{
    public function __construct(ManagerRegistry $registry)
    {
        parent::__construct($registry, BookingConfig::class);
    }

    // A single issued month protects the rate for the entire stay, even during a date edit.
    public function reportedCommissionPercent(int $bookingId): ?float
    {
        $rate = $this->getEntityManager()->getConnection()->fetchOne(<<<'SQL'
            SELECT b.commission_percent
            FROM all_bookings b
            WHERE b.id = :id AND (
                EXISTS (
                    SELECT 1 FROM owner_report_cycle c
                    WHERE c.unit_id = b.unit_id
                      AND c.report_month BETWEEN DATE_FORMAT(b.check_in, '%Y-%m')
                          AND DATE_FORMAT(DATE_SUB(b.check_out, INTERVAL 1 DAY), '%Y-%m')
                      AND (c.report_issued_at IS NOT NULL OR NULLIF(c.report_url, '') IS NOT NULL
                           OR c.email_status = 'SENT' OR c.payment_status = 'PAID')
                ) OR EXISTS (
                    SELECT 1 FROM unit_balance_ledger l
                    WHERE l.unit_id = b.unit_id
                      AND l.yearmonth BETWEEN DATE_FORMAT(b.check_in, '%Y-%m')
                          AND DATE_FORMAT(DATE_SUB(b.check_out, INTERVAL 1 DAY), '%Y-%m')
                      AND l.entry_type IN ('Month Report', 'REPORT_POSTING', 'Client Report Payment')
                )
            )
            SQL, ['id' => $bookingId]);

        return $rate === false ? null : (float) $rate;
    }

    public function findLatest(): ?BookingConfig
    {
        return $this->createQueryBuilder('c')
            // Keep this legacy global fallback independent of the Client-only rollout.
            ->andWhere('c.configCode <> :clientRate')
            ->setParameter('clientRate', 'client_1126')
            ->orderBy('c.effectiveDate', 'DESC')
            ->setMaxResults(1)
            ->getQuery()
            ->getOneOrNullResult();
    }
}
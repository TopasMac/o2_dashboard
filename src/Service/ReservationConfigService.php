<?php

namespace App\Service;

use App\Repository\BookingConfigRepository;
use App\Entity\BookingConfig;

class ReservationConfigService
{
    private BookingConfigRepository $configRepo;

    public function __construct(BookingConfigRepository $configRepo)
    {
        $this->configRepo = $configRepo;
    }

    public function forAirbnb(string $paymentType, \DateTimeInterface $checkIn): BookingConfig
    {
        if (strtoupper($paymentType) === 'CLIENT') {
            return $this->forClientAirbnb($checkIn);
        }

        return $this->getConfigForType(strtoupper($paymentType) === 'OWNERS2' ? 'o2' : 'client')
            ?? throw new \RuntimeException('Missing Airbnb booking configuration');
    }

    public function forClientAirbnb(\DateTimeInterface $checkIn): BookingConfig
    {
        $current = $this->configRepo->findOneBy(['configCode' => 'client_1126']);
        if ($current && $checkIn->format('Y-m-d') >= $current->getEffectiveDate()->format('Y-m-d')) {
            return $current;
        }

        return $this->getConfigForType('client') ?? throw new \RuntimeException('Missing Client booking configuration');
    }

    public function getConfigForType(string $type): ?BookingConfig
    {
        // Map reservation types to config codes
        $configMap = [
            'o2' => 'o2_0825',
            'client' => 'client_0825',
            'private_cash' => 'privcash_0825',
            'private_card' => 'privcard_0825',
        ];

        $configCode = $configMap[$type] ?? null;

        if (!$configCode) {
            throw new \InvalidArgumentException("Unknown reservation type: $type");
        }

        return $this->configRepo->findOneBy(['configCode' => $configCode]);
    }
}

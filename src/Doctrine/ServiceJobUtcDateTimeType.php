<?php

namespace App\Doctrine;

use Doctrine\DBAL\Platforms\AbstractPlatform;
use Doctrine\DBAL\Types\DateTimeImmutableType;
use Doctrine\DBAL\Types\ConversionException;

/** UTC completion instants, independent of the application's Cancun default timezone. */
final class ServiceJobUtcDateTimeType extends DateTimeImmutableType
{
    public function getName(): string { return 'service_job_utc_datetime'; }

    public function convertToDatabaseValue($value, AbstractPlatform $platform): ?string
    {
        if ($value instanceof \DateTimeImmutable) $value = $value->setTimezone(new \DateTimeZone('UTC'));
        return parent::convertToDatabaseValue($value, $platform);
    }

    public function convertToPHPValue($value, AbstractPlatform $platform): ?\DateTimeImmutable
    {
        if ($value === null) return null;
        if ($value instanceof \DateTimeImmutable) return $value->setTimezone(new \DateTimeZone('UTC'));
        $date = \DateTimeImmutable::createFromFormat('!'.$platform->getDateTimeFormatString(), $value, new \DateTimeZone('UTC'));
        if ($date === false) throw ConversionException::conversionFailedFormat($value, $this->getName(), $platform->getDateTimeFormatString());
        return $date;
    }
}

<?php

namespace App\Service;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Platforms\AbstractMySQLPlatform;

final class AirbnbReservationLock
{
    // There is no unique booking index. Hold the same connection lock across
    // the structured transaction and the iCal placeholder check/insert.
    public static function run(Connection $db, string $code, callable $work): mixed
    {
        if (!$db->getDatabasePlatform() instanceof AbstractMySQLPlatform) {
            return $work();
        }
        $key = 'airbnb:'.$code;
        if ((int) $db->fetchOne('SELECT GET_LOCK(?, 5)', [$key]) !== 1) {
            throw new \RuntimeException('Reservation lock unavailable.');
        }
        try {
            return $work();
        } finally {
            $db->fetchOne('SELECT RELEASE_LOCK(?)', [$key]);
        }
    }
}

<?php

namespace App\Service\ICal;

final class AirbnbListingId
{
    private const HOST = 'https://(?:www\.)?airbnb\.(?:com|co\.uk|com\.mx|ca|de|fr|es|it|com\.au)';

    public static function fromListing(?string $url): ?string
    {
        $pattern = '~^'.self::HOST.'/rooms/([1-9][0-9]{0,63})/?(?:[?#]|$)~i';

        return preg_match($pattern, trim((string) $url), $match) ? $match[1] : null;
    }

    public static function fromCalendar(?string $url): ?string
    {
        // Only trust Airbnb's export path. Never inspect the private feed token.
        $pattern = '~^'.self::HOST.'/calendar/ical/([1-9][0-9]{0,63})\.ics(?:[?#]|$)~i';

        return preg_match($pattern, trim((string) $url), $match) ? $match[1] : null;
    }
}

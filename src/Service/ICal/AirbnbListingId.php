<?php

namespace App\Service\ICal;

final class AirbnbListingId
{
    public static function fromCalendar(?string $url): ?string
    {
        // Only trust Airbnb's export path. Never inspect the private feed token.
        $pattern = '~^https://(?:www\.)?airbnb\.(?:com|co\.uk|com\.mx|ca|de|fr|es|it|com\.au)/calendar/ical/([1-9][0-9]{0,63})\.ics(?:[?#]|$)~i';

        return preg_match($pattern, trim((string) $url), $match) ? $match[1] : null;
    }
}

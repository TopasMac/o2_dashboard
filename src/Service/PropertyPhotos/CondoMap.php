<?php

namespace App\Service\PropertyPhotos;

use Doctrine\DBAL\Connection;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

use Symfony\Contracts\HttpClient\Exception\TransportExceptionInterface;
use Symfony\Contracts\HttpClient\HttpClientInterface;

final class CondoMap
{
    public function __construct(private HttpClientInterface $http)
    {
    }

    public static function read(Connection $db, int $id): ?array
    {
        return $db->fetchAssociative('SELECT latitude, longitude FROM condo_locations WHERE condo_id=?', [$id]) ?: null;
    }

    public static function save(Connection $db, int $id, array $input): ?array
    {
        if ($input === ['clear'=>true]) {
            $db->delete('condo_locations', ['condo_id'=>$id]);
            return null;
        }
        foreach (['latitude'=>90, 'longitude'=>180] as $field=>$limit) {
            $value = $input[$field] ?? null;
            if ((!is_float($value) && !is_int($value)) || !is_finite($value) || abs($value) > $limit) {
                throw new BadRequestHttpException('Check latitude and longitude.');
            }
        }
        $db->executeStatement('REPLACE INTO condo_locations (condo_id,latitude,longitude) VALUES (?,?,?)',
            [$id, $input['latitude'], $input['longitude']]);
        return self::read($db, $id);
    }

    public function pin(?string $url): ?array
    {
        $url = trim($url ?? '');
        // Only the saved share token leaves the dashboard. Never follow a redirect server-side.
        if (preg_match('~^https?://maps\.app\.goo\.gl/([a-zA-Z0-9_-]{1,128})/?(?:[?#].*)?$~iD', $url, $match)) {
            try {
                $response = $this->http->request('GET', 'https://maps.app.goo.gl/'.$match[1], [
                    'max_redirects'=>0, 'timeout'=>5, 'max_duration'=>8,
                ]);
                $url = $response->getHeaders(false)['location'][0] ?? '';
            } catch (TransportExceptionInterface) {
                return null;
            }
        }
        if (!preg_match('~^https?://(?:(?:www|maps)\.)?google\.(?:com|com\.mx|mx)/~i', $url)) {
            return null;
        }
        // @ coordinates describe the camera center, which may differ from the selected place.
        $number = '(-?\d{1,3}(?:\.\d+)?)';
        if (!preg_match("~!3d$number!4d$number(?=[!/?&#]|$)~", rawurldecode($url), $match)
            && !preg_match("~[?&](?:q|query)=$number, *$number(?=[&#]|$)~", urldecode($url), $match)) {
            return null;
        }
        $lat = (float) $match[1];
        $lng = (float) $match[2];
        return abs($lat) <= 90 && abs($lng) <= 180 ? [$lat, $lng] : null;
    }
}

<?php

declare(strict_types=1);

namespace App\Service\PropertyConfiguration;

use App\Service\PropertyPhotos\{CondoAmenities, CondoMap, RoomPlan, UnitLayout};
use App\Service\Storage\PrivateFiles;
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpKernel\Exception\{BadRequestHttpException, ConflictHttpException};

#[\Symfony\Component\DependencyInjection\Attribute\Exclude]
class DashboardConfiguration
{
    public function __construct(protected readonly Connection $db, protected readonly ConfigurationStore $store) {}

    protected function beds(array $view): array
    {
        $rooms = $view['rooms'];
        $expected = array_filter(UnitLayout::roomCounts($view['configuration']['layout']));
        if ($expected != array_count_values(array_column($rooms, 'type'))) {
            throw new BadRequestHttpException('Resolve rooms outside the configured layout before saving.');
        }
        $beds = [];
        foreach ($rooms as $room) {
            if ($room['beds']) {
                $beds[$room['type'].':'.$room['sequence']] = $room['beds'];
            }
        }
        return $beds;
    }

    public function saveUnit(PrivateFiles $files, RoomPlan $plan, int $id, array $source, array $input): array
    {
        return $files->db->transactional(function () use ($files,$plan,$id,$source,$input) {
            $view = $plan->save($id, $source, $input);
            try {
                $this->store->saveUnit($id, $input['revision'], $view['configuration']['layout'], $this->beds($view));
            } catch (\InvalidArgumentException $e) {
                throw new BadRequestHttpException($e->getMessage(), $e);
            }
            if ($files->db->getDatabasePlatform()->getName() === 'mysql') {
                // New temporary rows may have different auto-increment IDs than the authoritative rooms.
                $saved = $this->store->unit($id);
                foreach ($view['rooms'] as &$room) {
                    $room['id'] = $saved['rooms'][$room['type'].':'.$room['sequence']];
                }
                unset($room);
            }
            return $view;
        });
    }

    public function saveCondo(PrivateFiles $files, int $id, array $input, bool $map): array
    {
        return $files->db->transactional(function (Connection $cache) use ($id,$input,$map) {
            $profile = CondoAmenities::read($cache, $id);
            if (($input['revision'] ?? null) !== $profile['revision']) {
                throw new ConflictHttpException('Condo changed. Reload before saving.');
            }
            if ($map) {
                unset($input['revision']);
                CondoMap::save($cache, $id, $input);
                $input = $profile;
            }
            $profile = CondoAmenities::save($cache, $id, $input);
            $pin = CondoMap::read($cache, $id);
            $this->store->saveCondo($id, $input['revision'], $profile['amenities'], $profile['amenityNotes'], $pin ? array_values($pin) : null);
            return $map ? ['location'=>$pin,'revision'=>$profile['revision']] : $profile;
        });
    }

}

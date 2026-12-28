<?php

declare(strict_types=1);

namespace App\Service\PropertyConfiguration;

use App\Service\PropertyPhotos\{CondoAmenities, CondoMap, RoomPlan, UnitLayout};
use App\Service\Storage\PrivateFiles;
use Doctrine\DBAL\Connection;
use Symfony\Component\DependencyInjection\Attribute\When;
use Symfony\Component\HttpKernel\Exception\{BadRequestHttpException, ConflictHttpException};

/** Development only. MySQL owns the snapshots. SQLite retains the photo-facing room IDs. */
#[When(env: 'dev')]
final class LocalConfiguration extends DashboardConfiguration
{
    public function media(): \App\Service\Storage\DashboardMedia
    {
        $this->checkTarget();
        return new \App\Service\Storage\DashboardMedia($this->db);
    }

    public function checkTarget(): void
    {
        $params = $this->db->getParams();
        if (($params['host'] ?? '') !== '127.0.0.1' || (int)($params['port'] ?? 0) !== 3308
            || !empty($params['unix_socket']) || ($params['dbname'] ?? '') !== 'owners2_dev'
            || $this->db->fetchOne('SELECT DATABASE()') !== 'owners2_dev') {
            throw new \LogicException('Expected local owners2_dev.');
        }
    }

    /** One-time import only. Never replace a previously configured destination. */
    public function import(PrivateFiles $files): void
    {
        $cache = $files->db;
        $this->db->transactional(function () use ($files,$cache) {
            $plan = new RoomPlan($files);
            foreach ($cache->fetchFirstColumn('SELECT unit_id FROM room_plan') as $id) {
                $view = $plan->read($id, []);
                if (!$cache->fetchOne('SELECT 1 FROM unit_configuration WHERE unit_id=?', [$id])) {
                    throw new \LogicException('Review incomplete pilot plan before importing.');
                }
                $this->store->saveUnit($id, 0, $view['configuration']['layout'], $this->beds($view));
                $this->db->update('unit_layout', ['revision'=>$view['revision']], ['unit_id'=>$id]);
                $keys = array_map(fn ($r) => $r['type'].':'.$r['sequence'], $view['rooms']);
                $stored = $this->store->unit($id);
                if (array_diff($keys, array_keys($stored['rooms'])) || count($keys) !== count($stored['rooms'])
                    || $stored['beds'] != $this->beds($view)) {
                    throw new \LogicException('Review pilot room mapping.');
                }
            }
            foreach ($cache->fetchFirstColumn('SELECT condo_id FROM condo_amenities UNION SELECT condo_id FROM condo_locations') as $id) {
                $profile = CondoAmenities::read($cache, $id);
                $pin = CondoMap::read($cache, $id);
                $coordinates = $pin ? array_values($pin) : null;
                $this->store->saveCondo($id, 0, $profile['amenities'], $profile['amenityNotes'], $coordinates);
                $stored = $this->store->condo($id);
                if ($stored['coordinates'] !== $coordinates || $stored['amenityNotes'] != $profile['amenityNotes']) {
                    throw new \LogicException('Review pilot coordinates and notes.');
                }
                foreach ($stored['amenities'] as $key=>$value) {
                    if ($value !== ($profile['amenities'][$key] ?? null)) {
                        throw new \LogicException('Review pilot amenities.');
                    }
                }
                $this->db->update('condo_configuration', ['revision'=>max(1, $profile['revision'])], ['condo_id'=>$id]);
            }
        });
    }

    /** Replay a newer committed MySQL revision, including after an interrupted cache commit. */
    public function refresh(PrivateFiles $files): void
    {
        $files->db->transactional(function (Connection $cache) use ($files) {
            $units = $this->db->fetchAllKeyValue("SELECT unit_id,revision FROM unit_layout WHERE state='configured'");
            $condos = $this->db->fetchAllKeyValue('SELECT condo_id,revision FROM condo_configuration');
            $plans = $cache->fetchAllKeyValue('SELECT unit_id,revision FROM room_plan');
            $profiles = $cache->fetchAllKeyValue('SELECT condo_id,revision FROM condo_amenities');
            foreach ([[$plans,$units],[$profiles,$condos]] as [$local,$remote]) {
                foreach ($local as $id=>$revision) {
                    if (($remote[$id] ?? -1) < $revision) {
                        throw new \RuntimeException('MySQL configuration is behind the local library. Reconcile before continuing.');
                    }
                }
            }
            foreach (array_diff_assoc($units, $plans) as $id=>$revision) {
                $snapshot = $this->store->unit($id);
                $plan = new RoomPlan($files);
                $before = $plan->read($id, []);
                $existing = [];
                foreach ($before['rooms'] as $room) {
                    $existing[$room['type'].':'.$room['sequence']] = $room;
                }
                $rooms = [];
                foreach ($snapshot['rooms'] as $key=>$mysqlId) {
                    [$type] = explode(':', $key);
                    $room = $existing[$key] ?? ['type'=>$type,'customName'=>''];
                    $room['beds'] = $snapshot['beds'][$key] ?? [];
                    $rooms[] = $room;
                }
                $plan->save($id, [], ['revision'=>$before['revision'],'layout'=>$snapshot['layout'],'rooms'=>$rooms]);
                $cache->update('room_plan', ['revision'=>$snapshot['revision']], ['unit_id'=>$id]);
            }
            foreach (array_diff_assoc($condos, $profiles) as $id=>$revision) {
                $profile = $this->store->condo($id);
                CondoAmenities::save($cache, $id, ['revision'=>$profiles[$id] ?? 0] + $profile);
                $cache->update('condo_amenities', ['revision'=>$profile['revision']], ['condo_id'=>$id]);
                $pin = $profile['coordinates'];
                CondoMap::save($cache, $id, $pin ? ['latitude'=>$pin[0],'longitude'=>$pin[1]] : ['clear'=>true]);
            }
        });
    }
}

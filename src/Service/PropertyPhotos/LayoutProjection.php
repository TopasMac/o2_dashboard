<?php

namespace App\Service\PropertyPhotos;

use App\Entity\Unit;
use App\Service\Storage\PrivateFiles;
use Doctrine\Bundle\DoctrineBundle\Attribute\AsDoctrineListener;
use Doctrine\ORM\Event\PostLoadEventArgs;
use Doctrine\ORM\Event\PreUpdateEventArgs;
use Doctrine\ORM\Events;
use Symfony\Component\DependencyInjection\Attribute\AutowireServiceClosure;
use Symfony\Component\DependencyInjection\Attribute\When;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Contracts\Service\ResetInterface;

/** Local compatibility view. Never assign projected values to Doctrine's mapped fields. */
#[When(env: 'dev')]
#[When(env: 'prod')]
#[AsDoctrineListener(event: Events::postLoad)]
#[AsDoctrineListener(event: Events::preUpdate)]
final class LayoutProjection implements ResetInterface
{
    private ?array $layouts = null;
    private array $parking = [];

    public function __construct(#[AutowireServiceClosure(PrivateFiles::class)] private readonly \Closure $storage,
        private readonly ?\App\Service\Storage\PropertyDashboard $gate = null,
        private readonly ?\App\Service\Storage\ProductionStorage $production = null,
        private readonly ?\Doctrine\DBAL\Connection $mysql = null) {}

    #[\Symfony\Component\EventDispatcher\Attribute\AsEventListener(event: 'kernel.request', priority: 120)]
    public function reset(): void
    {
        $this->layouts = null;
        $this->parking = [];
    }

    private function load(): void
    {
        if ($this->layouts !== null) return;
        if ($this->gate && !$this->gate->enabled()) {
            $this->layouts = [];
            return;
        }
        if ($this->production) {
            $this->production->requireEnabled();
            $layouts = [];
            foreach ($this->mysql->fetchAllAssociative("SELECT unit_id,bedroom,pax,bathroom,parking FROM unit_layout WHERE state='configured'") as $row) {
                $n = $row['bedroom'];
                $layouts[$row['unit_id']] = ['type'=>$n === null ? null : ($n === 0 ? 'Studio' : $n.' Bdr'),
                    'pax'=>$row['pax'],'baths'=>$row['bathroom'],'assigned'=>$row['parking'],'beds'=>0,'bedConfig'=>[]];
            }
            foreach ($this->mysql->fetchAllAssociative('SELECT r.unit_id,b.bed_type,b.quantity FROM unit_room_bed b
                JOIN unit_room r ON r.id=b.room_id WHERE r.active=1 ORDER BY r.id,b.bed_type') as $row) {
                $id = $row['unit_id'];
                if (!isset($layouts[$id])) continue;
                for ($i=0;$i<$row['quantity'];++$i) {
                    $layouts[$id]['bedConfig'][] = ['type'=>$row['bed_type'],'count'=>1];
                    ++$layouts[$id]['beds'];
                }
            }
            $this->parking = $this->mysql->fetchAllKeyValue("SELECT condo_id,answer FROM condo_area WHERE code='parking'");
            $this->layouts = $layouts;
            return;
        }
        $db = ($this->storage)()->db;
        [$this->layouts, $this->parking] = $db->transactional(static function ($db) {
            $layouts = $parking = [];
            foreach ($db->fetchAllKeyValue('SELECT unit_id,layout FROM unit_configuration') as $id=>$json) {
                $layout = json_decode($json, true, 16, JSON_THROW_ON_ERROR);
                $n = $layout['bedroom'];
                $layouts[$id] = [
                    'type'=>$n === null ? null : ($n === 0 ? 'Studio' : $n.' Bdr'),
                    'pax'=>$layout['pax'], 'baths'=>$layout['bathroom'],
                    'beds'=>0, 'bedConfig'=>[], 'assigned'=>$layout['parking'] ?? null,
                ];
            }
            foreach ($db->fetchAllAssociative('SELECT r.unit_id,b.type,b.quantity FROM room_bed b
                JOIN unit_room r ON r.id=b.room_id WHERE r.active=1 ORDER BY r.unit_id,r.position,b.rowid') as $bed) {
                $id = $bed['unit_id'];
                if (!isset($layouts[$id])) continue;
                // The legacy editor and several reports expect one entry per physical bed.
                for ($i=0; $i<$bed['quantity']; ++$i) {
                    $layouts[$id]['bedConfig'][] = ['type'=>$bed['type'], 'count'=>1];
                    ++$layouts[$id]['beds'];
                }
            }
            foreach ($db->fetchAllKeyValue('SELECT condo_id,settings FROM condo_amenities') as $id=>$json) {
                $parking[$id] = json_decode($json, true, 8, JSON_THROW_ON_ERROR)['parking'] ?? null;
            }
            return [$layouts, $parking];
        });
    }

    public function postLoad(PostLoadEventArgs $event): void
    {
        $unit = $event->getObject();
        if (!$unit instanceof Unit) return;
        $this->load();
        if ($this->gate && !$this->gate->enabled()) return;
        $layout = $this->layouts[$unit->getId()] ?? null;
        $mode = $this->parking[$unit->getCondoId()] ?? null;
        $parking = match ($mode) {
            'none'=>'No',
            'firstCome'=>'First come, first served',
            'assigned'=>match ($layout['assigned'] ?? null) { 1=>'Assigned', 0=>'No', default=>null },
            default=>null,
        };
        $unit->applyLocalLayout($layout, $parking);
    }

    public function preUpdate(PreUpdateEventArgs $event): void
    {
        $unit = $event->getObject();
        if (!$unit instanceof Unit) return;
        $fields = array_keys($event->getEntityChangeSet());
        if (!$unit->allowsLegacyLayoutChanges($fields)) {
            throw new ConflictHttpException('Edit the layout and beds in Unit Details → Configuration.');
        }
    }

    public function projectTypes(array $rows, string $id = 'id', string $field = 'type'): array
    {
        $this->load();
        foreach ($rows as &$row) {
            if (isset($this->layouts[$row[$id]])) $row[$field] = $this->layouts[$row[$id]]['type'];
        }
        return $rows;
    }
}

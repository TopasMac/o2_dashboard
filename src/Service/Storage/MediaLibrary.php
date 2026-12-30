<?php

declare(strict_types=1);

namespace App\Service\Storage;

use App\Service\PropertyPhotos\{Gallery,PhotoVariants};
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpKernel\Exception\{ConflictHttpException, NotFoundHttpException};

/** Internal repository. Callers must authorize the administrator and owner before use. */
final class MediaLibrary
{
    public function __construct(private readonly Connection $db, private readonly PrivateObjects $objects) {}

    private static function ownerColumn(string $type): string
    {
        return match ($type) {
            'unit'=>'unit_id', 'condo'=>'condo_id',
            default=>throw new NotFoundHttpException(),
        };
    }

    /** Owner gallery, including metadata for the administrator, never object keys. */
    public function gallery(string $type, int $owner, bool $archived = false): array
    {
        $column = self::ownerColumn($type);
        return $this->db->fetchAllAssociative("SELECT a.id,a.revision,a.position,a.cover,a.room_id,a.area_id,
            a.division,a.caption,a.alt,a.caption_es,a.alt_es,a.labels,a.original_name,a.recommendation,
            a.tour_position,a.tour_cover,v.width,v.height,v.byte_size
            FROM media_asset a JOIN media_variant v ON v.asset_id=a.id AND v.variant='original'
            WHERE a.$column=? AND a.state=? ORDER BY a.position,a.id", [$owner,$archived ? 'archived' : 'ready']);
    }

    private function checkOwner(string $type, int $owner, ?int $assignment, bool $lock): void
    {
        self::ownerColumn($type);
        $suffix = $lock ? ' FOR UPDATE' : '';
        if (!$this->db->fetchOne("SELECT id FROM $type WHERE id=?".$suffix,[$owner])) throw new NotFoundHttpException();
        if ($assignment === null) return;
        $sql = $type === 'unit' ? 'SELECT id FROM unit_room WHERE unit_id=? AND active=1 AND id=?'
            : 'SELECT id FROM condo_area WHERE condo_id=? AND id=?';
        if (!$this->db->fetchOne($sql.$suffix,[$owner,$assignment])) throw new NotFoundHttpException();
    }

    /** Assignment is the MySQL unit_room or condo_area ID, never a pilot ID. */
    public function upload(string $type, int $owner, int $actor, string $bytes, ?string $filename, ?int $assignment): string
    {
        if ($this->db->isTransactionActive() || $actor < 1) throw new \LogicException('Independent admin upload required.');
        $column = self::ownerColumn($type);
        $this->checkOwner($type,$owner,$assignment,false);
        $filename = PhotoVariants::filename($filename);
        $variants = PhotoVariants::generate($bytes);
        $hash = hash('sha256',$bytes);
        if ($this->db->fetchOne("SELECT id FROM media_asset WHERE $column=? AND live_hash=?",[$owner,$hash])) {
            throw new ConflictHttpException('Photo already exists, including archived photos.');
        }
        $id = bin2hex(random_bytes(16));
        $generation = bin2hex(random_bytes(16));
        $recovery = new MediaRecovery($this->db,$this->objects);
        $staged = [];
        try {
            foreach ($variants as $variant=>$data) {
                $key = "$id-$generation-$variant";
                $recovery->stage($key,$data['bytes'],hash('sha256',$data['bytes']));
                $staged[$key] = ['asset_id'=>$id,'variant'=>$variant,'object_key'=>$key,
                    'checksum'=>hash('sha256',$data['bytes']),'byte_size'=>strlen($data['bytes']),
                    'width'=>$data['width'],'height'=>$data['height'],'mime'=>$data['mime']];
            }
            $this->db->transactional(function () use ($type,$owner,$actor,$filename,$assignment,$column,$id,$generation,$hash,$staged,$recovery) {
                $recovery->claim(array_column($staged,'checksum','object_key'));
                $this->checkOwner($type,$owner,$assignment,true);
                $order = $this->db->fetchAssociative("SELECT COALESCE(MAX(position),0)+1 AS next_position,
                    COUNT(CASE WHEN state='ready' THEN 1 END) AS visible FROM media_asset WHERE $column=?",[$owner]);
                $this->db->insert('media_import',['generation'=>$generation,'state'=>'ready',
                    'source_digest'=>hash('sha256','upload:'.$id.':'.$hash)]);
                $this->db->insert('media_asset',[
                    'id'=>$id,'generation'=>$generation,$column=>$owner,
                    ($type === 'unit' ? 'room_id' : 'area_id')=>$assignment,
                    'creator'=>$actor,'created_at'=>gmdate('Y-m-d H:i:s'),'state'=>'ready',
                    'original_name'=>$filename,'original_hash'=>$hash,'position'=>$order['next_position'],
                    'cover'=>(int)!$order['visible'],'tour_cover'=>0,'division'=>'','caption'=>'','alt'=>'',
                    'caption_es'=>'','alt_es'=>'','labels'=>'[]',
                ]);
                foreach ($staged as $row) $this->db->insert('media_variant',$row);
                $this->db->insert('media_event',['asset_id'=>$id,'actor'=>$actor,'action'=>'upload']);
            });
        } catch (\Throwable $error) {
            $recovery->abandon(array_keys($staged));
            if ($error instanceof \Doctrine\DBAL\Exception\UniqueConstraintViolationException) {
                throw new ConflictHttpException('Photo already exists.');
            }
            throw $error;
        }
        return $id;
    }

    public function edit(string $type, int $owner, string $asset, int $revision, int $actor, ?int $assignment, array $input): void
    {
        $column = self::ownerColumn($type);
        if ($actor < 1) throw new \LogicException('Expected an administrator ID.');
        $fields = Gallery::metadata(['division'=>''] + $input);
        $es = Gallery::metadata(['division'=>'','labels'=>[],'caption'=>$input['captionEs'] ?? null,'alt'=>$input['altEs'] ?? null]);
        foreach (['caption', 'alt'] as $field) {
            if (isset($input[$field.'Es'])) $fields[$field.'_es'] = $es[$field];
        }
        $this->db->transactional(function () use ($type,$owner,$asset,$revision,$actor,$assignment,$column,$fields) {
            $this->checkOwner($type,$owner,$assignment,true);
            $changed = $this->db->update('media_asset',$fields + [
                'revision'=>$revision+1,
                ($type === 'unit' ? 'room_id' : 'area_id')=>$assignment,
            ],['id'=>$asset,$column=>$owner,'state'=>'ready','revision'=>$revision]);
            if (!$changed) throw new ConflictHttpException('Reload the photo before editing.');
            $this->db->insert('media_event',['asset_id'=>$asset,'actor'=>$actor,'action'=>'edit']);
        });
    }

    public function channel(int $unit, string $channel): array
    {
        return $this->db->fetchAllAssociative("SELECT c.asset_id,c.position,c.is_main
            FROM media_channel c JOIN unit u ON u.id=c.unit_id JOIN media_asset a ON a.id=c.asset_id
            WHERE c.unit_id=? AND c.channel=? AND a.state='ready'
            AND (a.unit_id=u.id OR a.condo_id=u.condo_id) ORDER BY c.position", [$unit,$channel]);
    }

    public function select(int $unit, string $channel, string $asset, int $position, bool $main): void
    {
        $inserted = $this->db->executeStatement("INSERT INTO media_channel (unit_id,channel,asset_id,position,is_main)
            SELECT u.id,?,a.id,?,? FROM unit u JOIN media_asset a ON a.unit_id=u.id OR a.condo_id=u.condo_id
            WHERE u.id=? AND a.id=? AND a.state='ready'", [$channel,$position,(int)$main,$unit,$asset]);
        if (!$inserted) throw new NotFoundHttpException();
    }

    /** Admin tiles include archived assets but always use the original owner's URL. */
    public function preview(string $type, int $owner, string $asset, string $variant): array
    {
        if (!in_array($variant,['thumbnail','preview'],true)) throw new NotFoundHttpException();
        $column = self::ownerColumn($type);
        $row = $this->db->fetchAssociative("SELECT v.object_key,v.checksum,v.mime,a.generation FROM media_variant v
            JOIN media_asset a ON a.id=v.asset_id WHERE a.$column=? AND a.state<>'deleted' AND a.id=? AND v.variant=?",
            [$owner,$asset,$variant]);
        return $this->verified($row,$asset,$variant);
    }

    public function read(string $type, int $owner, string $asset, string $variant): array
    {
        $scope = match ($type) {
            'unit'=>'(a.unit_id=? OR a.condo_id=(SELECT condo_id FROM unit WHERE id=?))',
            'condo'=>'a.condo_id=?',
            default=>throw new NotFoundHttpException(),
        };
        $args = $type === 'unit' ? [$owner,$owner] : [$owner];
        $row = $this->db->fetchAssociative("SELECT v.object_key,v.checksum,v.mime,a.generation FROM media_variant v
            JOIN media_asset a ON a.id=v.asset_id WHERE $scope AND a.state='ready' AND a.id=? AND v.variant=?",
            [...$args,$asset,$variant]);
        return $this->verified($row,$asset,$variant);
    }

    private function verified(array|false $row, string $asset, string $variant): array
    {
        if (!$row) throw new NotFoundHttpException();
        if ($row['object_key'] !== $asset.'-'.$row['generation'].'-'.$variant) {
            throw new \RuntimeException('Unexpected object identity.');
        }
        return ['mime'=>$row['mime'],'checksum'=>$row['checksum'],'bytes'=>$this->objects->read($row['object_key'], $row['checksum'])];
    }

    public function changeState(string $type, int $owner, string $asset, int $revision, string $state, int $actor): void
    {
        $column = match ($type) {
            'unit'=>'unit_id', 'condo'=>'condo_id', default=>throw new NotFoundHttpException(),
        };
        if (!in_array($state, ['archived','ready','deleted'], true)) throw new \InvalidArgumentException();
        $this->db->transactional(function () use ($column,$owner,$asset,$revision,$state,$actor) {
            $changed = $this->db->executeStatement("UPDATE media_asset SET state=?,revision=revision+1,
                cover=0,tour_cover=0 WHERE $column=? AND id=? AND revision=? AND state<>'deleted' AND state<>?",
                [$state,$owner,$asset,$revision,$state]);
            if (!$changed) throw new ConflictHttpException('Check the photo owner and revision.');
            $this->db->delete('media_channel', ['asset_id'=>$asset]);
            $this->db->insert('media_event', ['asset_id'=>$asset,'actor'=>$actor,'action'=>$state]);
            if ($state === 'deleted') {
                $this->db->update('media_asset', [
                    'original_name'=>null,'room_id'=>null,'area_id'=>null,'division'=>'',
                    'caption'=>'','caption_es'=>'','alt'=>'','alt_es'=>'','labels'=>'[]','recommendation'=>null,
                ], ['id'=>$asset]);
                $this->db->insert('media_cleanup', ['asset_id'=>$asset]);
            }
        });
    }

    public function cleanup(string $asset): void
    {
        if ($this->db->isTransactionActive()) {
            throw new \LogicException('Only process committed deletion jobs.');
        }
        // Commit each successful variant separately so retries resume at the failed file.
        do {
            $more = $this->db->transactional(function () use ($asset) {
                $generation = $this->db->fetchOne("SELECT a.generation FROM media_cleanup q JOIN media_asset a ON a.id=q.asset_id
                    WHERE a.state='deleted' AND a.id=? FOR UPDATE", [$asset]);
                if (!$generation) {
                    if ($this->db->fetchOne('SELECT 1 FROM media_cleanup WHERE asset_id=?',[$asset])) {
                        throw new \RuntimeException('Review inconsistent deletion queue.');
                    }
                    return false;
                }
                $row = $this->db->fetchAssociative('SELECT object_key,checksum,variant FROM media_variant
                    WHERE asset_id=? ORDER BY variant LIMIT 1 FOR UPDATE',[$asset]);
                if (!$row) {
                    $this->db->delete('media_cleanup',['asset_id'=>$asset]);
                    return false;
                }
                if ($row['object_key'] !== $asset.'-'.$generation.'-'.$row['variant']) {
                    throw new \RuntimeException('Unexpected cleanup object identity.');
                }
                $this->objects->remove($row['object_key'],$row['checksum']);
                $this->db->delete('media_variant',['asset_id'=>$asset,'variant'=>$row['variant']]);
                return true;
            });
        } while ($more);
    }
}

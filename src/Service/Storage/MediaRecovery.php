<?php

declare(strict_types=1);

namespace App\Service\Storage;

use Doctrine\DBAL\Connection;
use Symfony\Component\DependencyInjection\Attribute\Exclude;

/** Only journaled keys can be reclaimed. Never list or sweep a bucket. */
#[Exclude]
final class MediaRecovery
{
    public function __construct(private readonly Connection $db, private readonly PrivateObjects $objects) {}

    private function independent(): void
    {
        if ($this->db->isTransactionActive()) throw new \LogicException('Independent recovery transaction required.');
    }

    public function stage(string $key, string $bytes, string $checksum): void
    {
        $this->independent();
        if (!hash_equals($checksum,hash('sha256',$bytes))) throw new \RuntimeException('Invalid source checksum.');
        $this->db->executeStatement('INSERT INTO media_pending_upload (object_key,checksum,retry_at)
            VALUES (?,?,CURRENT_TIMESTAMP + INTERVAL 1 HOUR)',[$key,$checksum]);
        // The intent is durable even if the process dies before the remote response.
        $this->db->transactional(function () use ($key,$bytes) {
            if (!$this->db->fetchOne('SELECT 1 FROM media_pending_upload WHERE object_key=? FOR UPDATE',[$key])) {
                throw new \RuntimeException('Upload expired.');
            }
            $this->objects->put($key,$bytes);
        });
    }

    /** Claim all variants in the same transaction as the metadata commit. */
    public function claim(array $checksums): void
    {
        if (!$this->db->isTransactionActive()) throw new \LogicException('Missing metadata transaction.');
        foreach ($checksums as $key=>$hash) {
            if ($this->db->delete('media_pending_upload',['object_key'=>$key,'checksum'=>$hash]) !== 1) {
                throw new \RuntimeException('Upload expired. Retry the upload.');
            }
        }
    }

    public function abandon(array $keys): void
    {
        foreach ($keys as $key) {
            try {
                $this->reclaim($key,false);
            } catch (\Throwable) {
                error_log('Private media recovery pending for '.$key);
            }
        }
    }

    private function reclaim(string $key, bool $due): bool
    {
        $this->independent();
        return $this->db->transactional(function () use ($key,$due) {
            $hash = $this->db->fetchOne('SELECT checksum FROM media_pending_upload WHERE object_key=?'
                .($due ? ' AND retry_at<=CURRENT_TIMESTAMP' : '').' FOR UPDATE',[$key]);
            if (!$hash) return false;
            if (!preg_match('/\A([a-f0-9]{32})-[a-f0-9]{32}-(original|preview|thumbnail)\z/',$key,$match)) {
                throw new \RuntimeException('Invalid upload intent.');
            }
            $reference = $this->db->fetchOne('SELECT checksum FROM media_variant WHERE object_key=? FOR UPDATE',[$key]);
            if ($reference === false) {
                if ($this->db->fetchOne('SELECT 1 FROM media_asset WHERE id=? FOR UPDATE',[$match[1]])) {
                    throw new \RuntimeException('Review existing asset before recovery.');
                }
                $this->objects->remove($key,$hash);
            } elseif (!hash_equals($hash,$reference)) {
                throw new \RuntimeException('Conflicting reference.');
            }
            $this->db->delete('media_pending_upload',['object_key'=>$key]);
            return true;
        });
    }

    public static function report(Connection $db): array
    {
        return [
            'assets'=>$db->fetchOne("SELECT COUNT(*) FROM media_asset WHERE state<>'deleted'"),
            'variants'=>$db->fetchOne("SELECT COUNT(*) FROM media_variant v JOIN media_asset a ON v.asset_id=a.id WHERE a.state<>'deleted'"),
            'pending'=>$db->fetchOne('SELECT COUNT(*) FROM media_pending_upload'),
            'deletions'=>$db->fetchOne('SELECT COUNT(*) FROM media_cleanup'),
            'overdue_uploads'=>$db->fetchOne('SELECT COUNT(*) FROM media_pending_upload WHERE retry_at<=CURRENT_TIMESTAMP'),
            'overdue_deletions'=>$db->fetchOne('SELECT COUNT(*) FROM media_cleanup WHERE retry_at<=CURRENT_TIMESTAMP'),
            'failed_jobs'=>$db->fetchOne('SELECT (SELECT COUNT(*) FROM media_cleanup WHERE attempts>0)
                + (SELECT COUNT(*) FROM media_pending_upload WHERE attempts>0)'),
            'staging_imports'=>$db->fetchOne("SELECT COUNT(*) FROM media_import WHERE state='staging'"),
            'incomplete'=>$db->fetchOne("SELECT COUNT(*) FROM media_asset a WHERE state<>'deleted'
                AND (SELECT COUNT(*) FROM media_variant v WHERE v.asset_id=a.id)<>3"),
            'unqueued'=>$db->fetchOne("SELECT COUNT(*) FROM media_asset a WHERE state='deleted'
                AND EXISTS(SELECT 1 FROM media_variant v WHERE v.asset_id=a.id)
                AND NOT EXISTS(SELECT 1 FROM media_cleanup c WHERE c.asset_id=a.id)"),
        ];
    }

    public function retry(int $limit): array
    {
        $this->independent();
        if ($limit < 1 || $limit > 100) throw new \InvalidArgumentException('Expected 1–100 jobs.');
        $library = new MediaLibrary($this->db,$this->objects);
        $failed = $recovered = 0;
        $jobs = $this->db->fetchAllAssociative("SELECT object_key AS job, retry_at, 1 AS pending FROM media_pending_upload
            WHERE retry_at<=CURRENT_TIMESTAMP UNION ALL SELECT asset_id, retry_at, 0 FROM media_cleanup
            WHERE retry_at<=CURRENT_TIMESTAMP ORDER BY retry_at, job LIMIT $limit");
        foreach ($jobs as $row) {
            $id = $row['job'];
            try {
                if ($row['pending']) {
                    if (!$this->reclaim($id,true)) continue;
                } else {
                    $library->cleanup($id);
                }
                ++$recovered;
            } catch (\Throwable) {
                ++$failed;
                [$table,$field] = $row['pending'] ? ['media_pending_upload','object_key'] : ['media_cleanup','asset_id'];
                $this->db->executeStatement("UPDATE $table SET retry_at=TIMESTAMPADD(MINUTE,LEAST(360,5*POW(2,LEAST(attempts,7))),CURRENT_TIMESTAMP),
                    attempts=attempts+1 WHERE $field=? AND retry_at<=CURRENT_TIMESTAMP",[$id]);
            }
        }
        return compact('recovered','failed');
    }

    public function verify(): array
    {
        $checked = $failed = 0;
        $issues = [];
        $cursor = '';
        do {
            $rows = $this->db->fetchAllAssociative("SELECT a.id,a.generation,v.object_key,v.checksum,v.variant,v.byte_size
                FROM media_variant v JOIN media_asset a ON a.id=v.asset_id
                WHERE a.state<>'deleted' AND v.object_key>? ORDER BY v.object_key LIMIT 100",[$cursor]);
            foreach ($rows as $row) {
                ++$checked;
                $cursor = $row['object_key'];
                try {
                    if ($cursor !== $row['id'].'-'.$row['generation'].'-'.$row['variant']
                        || strlen($this->objects->read($cursor,$row['checksum'])) !== (int)$row['byte_size']) {
                        throw new \RuntimeException('Invalid variant.');
                    }
                } catch (\Throwable) {
                    ++$failed;
                    if (count($issues)<20) $issues[] = $row['id'].'/'.$row['variant'];
                }
            }
        } while (count($rows)===100);
        return compact('checked','failed','issues');
    }
}

<?php

namespace App\Service\Storage;

use App\Service\PropertyConfiguration\LocalConfiguration;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\DriverManager;
use Doctrine\DBAL\ParameterType;
use Doctrine\DBAL\Schema\Schema;
use LocalPhotos\Version20261226000100;
use LocalPhotos\Version20261226000200;
use LocalPhotos\Version20261226000300;
use LocalPhotos\Version20261226000400;
use LocalPhotos\Version20261226000500;
use LocalPhotos\Version20261226000600;
use LocalPhotos\Version20261226000700;
use LocalPhotos\Version20261226000800;
use LocalPhotos\Version20261226000900;
use LocalPhotos\Version20261226001000;
use LocalPhotos\Version20261226001100;
use LocalPhotos\Version20261226001200;
use LocalPhotos\Version20261226001300;
use LocalPhotos\Version20261226001400;
use LocalPhotos\Version20261226001500;
use LocalPhotos\Version20261226001600;
use LocalPhotos\Version20261226001700;
use Psr\Log\NullLogger;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

final class PrivateFiles
{
    public readonly Connection $db;
    public readonly bool $previewOnly;
    private readonly ?DashboardMedia $media;
    public readonly ?\App\Service\PropertyConfiguration\DashboardConfiguration $configuration;

    public function __construct(#[Autowire('%kernel.project_dir%/var/private/property-photos')] string $directory, ?LocalConfiguration $configuration = null, ?DashboardMedia $projection = null,
        #[Autowire('%kernel.environment%')] string $environment = 'dev', ?MysqlWorkspace $workspace = null, ?ProductionStorage $production = null,
        ?DevelopmentPreviews $previews = null)
    {
        $preview = $environment === 'dev' ? $previews?->workspace() : null;
        $this->previewOnly = $preview !== null;
        if ($preview) $workspace = $preview;
        if ($environment === 'prod' && $production) {
            $workspace = $production->workspace();
        }
        if ($workspace) {
            $this->db = $workspace->open();
            $this->configuration = $workspace->configuration();
            $this->media = $workspace->media();
            $workspace->load($this,$this->media);
            return;
        }
        if (!in_array($environment,['dev','test'],true)) {
            throw new \LogicException('The SQLite pilot is unavailable outside development and tests.');
        }
        $memory = $directory === ':memory:';
        if (!$memory && !is_dir($directory) && !@mkdir($directory, 0700, true) && !is_dir($directory)) {
            throw new \RuntimeException('Private storage unavailable.');
        }
        $marker = $directory.'/development-s3.enabled';
        $active = !$memory && is_file($marker);
        if ($active && (!$configuration || !is_file($directory.'/mysql.enabled'))) {
            throw new \LogicException('Development media requires local MySQL configuration.');
        }
        $this->media = $active ? $configuration->media() : ($memory ? $projection : null);
        $db = $this->db = DriverManager::getConnection(['driver'=>'pdo_sqlite'] +
            ($memory ? ['memory'=>true] : ['path'=>$directory.($active ? '/media.sqlite' : '/library.sqlite')]));
        $db->executeStatement('PRAGMA foreign_keys = ON');
        $db->executeStatement('PRAGMA busy_timeout = 5000');
        self::migrateLocalDatabase($db);
        $enabled = !$memory && is_file($directory.'/mysql.enabled');
        if ($enabled && !$configuration) {
            throw new \LogicException('The local MySQL configuration adapter is unavailable.');
        }
        $this->configuration = $enabled ? $configuration : null;
        if ($this->configuration) {
            $this->configuration->checkTarget();
            $this->configuration->refresh($this);
            if ($active) $this->media->refresh($db, trim(file_get_contents($marker)));
        }
    }

    private static function migrateLocalDatabase(Connection $db): void
    {
        $migrations = [
            Version20261226000100::class,
            Version20261226000200::class,
            Version20261226000300::class,
            Version20261226000400::class,
            Version20261226000500::class,
            Version20261226000600::class,
            Version20261226000700::class,
            Version20261226000800::class,
            Version20261226000900::class,
            Version20261226001000::class,
            Version20261226001100::class,
            Version20261226001200::class,
            Version20261226001300::class,
            Version20261226001400::class,
            Version20261226001500::class,
            Version20261226001600::class,
            Version20261226001700::class,
        ];
        if ((int) $db->fetchOne('PRAGMA user_version') >= count($migrations)) {
            return;
        }

        // SQLite's default deferred transaction lets workers read the same stale version.
        // Reserve the writer first, then recheck after any competing worker commits.
        $db->executeStatement('BEGIN IMMEDIATE');
        try {
            $version = (int) $db->fetchOne('PRAGMA user_version');
            foreach (array_slice($migrations, $version) as $class) {
                require_once dirname(__DIR__, 3).'/local-migrations/photos/'.basename(str_replace('\\', '/', $class)).'.php';
                $migration = new $class($db, new NullLogger());
                $migration->up(new Schema());
                foreach ($migration->getSql() as $query) {
                    $db->executeStatement($query->getStatement());
                }
            }
            $db->executeStatement('COMMIT');
        } catch (\Throwable $error) {
            $db->executeStatement('ROLLBACK');
            throw $error;
        }
    }

    public function write(callable $operation, ?callable $beforeCommit = null, bool $commitUnchanged = false): mixed
    {
        if ($this->previewOnly) throw new \Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException();
        if ($this->media) return $this->media->write($this->db, $operation, $beforeCommit, $commitUnchanged);
        return $this->db->transactional(static function ($db) use ($operation, $beforeCommit) {
            $result = $operation($db);
            if ($beforeCommit) $beforeCommit();
            return $result;
        });
    }

    /** @param array<string, array{bytes:string,mime:string,width:?int,height:?int}> $variants */
    public function create(string $purpose, int $actor, array $variants): string
    {
        if (!$this->db->isTransactionActive() || !isset($variants['original'])) {
            throw new \LogicException('Create the original and its business association in one transaction.');
        }
        $id = bin2hex(random_bytes(16));
        $this->db->insert('files', ['id'=>$id, 'purpose'=>$purpose, 'creator'=>$actor]);
        foreach ($variants as $name => $variant) {
            $bytes = $variant['bytes'];
            $this->db->insert('objects', [
                'file_id'=>$id, 'variant'=>$name, 'mime'=>$variant['mime'],
                'checksum'=>hash('sha256', $bytes), 'size'=>strlen($bytes),
                'width'=>$variant['width'], 'height'=>$variant['height'], 'bytes'=>$this->media?->stage($id,$name,$bytes) ?? $bytes,
            ], ['bytes'=>ParameterType::BINARY]);
        }

        return $id;
    }

    public function contents(string $id, string $variant): ?array
    {
        if ($this->media) return $this->media->contents($id, $variant);
        $result = $this->db->fetchAssociative(
            'SELECT mime, bytes, checksum FROM objects WHERE file_id=? AND variant=?', [$id, $variant]
        );
        if (!$result) {
            return null;
        }
        if (!hash_equals($result['checksum'], hash('sha256', $result['bytes']))) {
            throw new \RuntimeException('Private file integrity check failed.');
        }

        return $result;
    }

    public function record(string $id, int $actor, string $action): void
    {
        $this->db->insert('file_events', ['file_id'=>$id, 'actor'=>$actor, 'action'=>$action]);
    }
}

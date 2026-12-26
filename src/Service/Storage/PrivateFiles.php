<?php

namespace App\Service\Storage;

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
use Psr\Log\NullLogger;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

final class PrivateFiles
{
    public readonly Connection $db;

    public function __construct(#[Autowire('%kernel.project_dir%/var/private/property-photos')] string $directory)
    {
        $memory = $directory === ':memory:';
        if (!$memory && !is_dir($directory) && !@mkdir($directory, 0700, true) && !is_dir($directory)) {
            throw new \RuntimeException('Private storage unavailable.');
        }
        $db = $this->db = DriverManager::getConnection(['driver'=>'pdo_sqlite'] +
            ($memory ? ['memory'=>true] : ['path'=>$directory.'/library.sqlite']));
        $db->executeStatement('PRAGMA foreign_keys = ON');
        $db->executeStatement('PRAGMA busy_timeout = 5000');
        $version = (int) $db->fetchOne('PRAGMA user_version');
        foreach ([Version20261226000100::class, Version20261226000200::class, Version20261226000300::class, Version20261226000400::class, Version20261226000500::class, Version20261226000600::class, Version20261226000700::class] as $index => $class) {
            if ($version > $index) {
                continue;
            }
            require_once dirname(__DIR__, 3).'/local-migrations/photos/'.basename(str_replace('\\', '/', $class)).'.php';
            $migration = new $class($db, new NullLogger());
            $migration->up(new Schema());
            $db->transactional(static function (Connection $db) use ($migration) {
                foreach ($migration->getSql() as $query) {
                    $db->executeStatement($query->getStatement());
                }
            });
        }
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
                'width'=>$variant['width'], 'height'=>$variant['height'], 'bytes'=>$bytes,
            ], ['bytes'=>ParameterType::BINARY]);
        }

        return $id;
    }

    public function contents(string $id, string $variant): ?array
    {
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

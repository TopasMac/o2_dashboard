<?php

declare(strict_types=1);

namespace App\Service\Storage;

use App\Service\PropertyConfiguration\ConfigurationStore;
use Doctrine\DBAL\Connection;
use Symfony\Component\DependencyInjection\Attribute\{Autowire,When};

/** Private application service. No AWS or SQL during container startup. */
#[When(env: 'prod')]
final class ProductionStorage implements ReleaseTarget
{
    public function __construct(
        private readonly Connection $db,
        #[Autowire('%kernel.environment%')] private readonly string $environment,
        #[Autowire('%env(HAUSIN_PRODUCTION_MEDIA)%')] private readonly string $enabled,
        #[Autowire('%env(HAUSIN_PROPERTY_DATABASE)%')] private readonly string $database,
        private readonly ?\Symfony\Component\HttpFoundation\RequestStack $requests = null,
    ) {}

    private function checkDatabase(): void
    {
        if ($this->environment !== 'prod' || $this->database === ''
            || in_array($this->database, ['owners2_dev','unit_fixture'], true)
            || $this->db->getDatabasePlatform()->getName() !== 'mysql'
            || $this->db->fetchOne('SELECT DATABASE()') !== $this->database) {
            throw new \LogicException('Unexpected property database.');
        }
    }

    public function configuration(): ConfigurationStore
    {
        $this->checkDatabase();
        return new ConfigurationStore($this->db);
    }

    public function requireEnabled(): void
    {
        if ($this->environment !== 'prod' || $this->enabled !== '1') {
            throw new \LogicException('Production media disabled.');
        }
        $this->checkDatabase();
    }

    public function releaseObjects(string $database): PrivateObjects
    {
        if ($database !== $this->database) {
            throw new \LogicException('Release target mismatch.');
        }
        $this->requireEnabled();
        return ProductionS3::open($this);
    }

    public function workspace(): MysqlWorkspace
    {
        $this->requireEnabled();
        $attrs = $this->requests?->getCurrentRequest()?->attributes;
        $owner = (int)($attrs?->get('owner') ?? $attrs?->get('id') ?? 0);
        $type = $attrs?->get('type') ?? ($attrs?->has('owner') ? 'unit' : 'condo');
        return new MysqlWorkspace($this->db, new class($this) implements PrivateObjects {
            private ?ProductionS3 $client = null;
            public function __construct(private readonly ProductionStorage $storage) {}
            private function client(): ProductionS3
            {
                return $this->client ??= ProductionS3::open($this->storage);
            }
            public function put(string $key, string $bytes): void { $this->client()->put($key,$bytes); }
            public function read(string $key, string $checksum): string { return $this->client()->read($key,$checksum); }
            public function remove(string $key, string $checksum): void { $this->client()->remove($key,$checksum); }
        }, $owner > 0 ? [$type,$owner] : null);
    }

    public function photos(): MediaLibrary
    {
        return new MediaLibrary($this->db, ProductionS3::open($this));
    }
}

<?php

declare(strict_types=1);

namespace App\Command;

use App\Service\PropertyConfiguration\ExistingProperties;
use App\Service\Storage\{MediaRecovery, ProductionStorage, PropertyPackage, PropertyRelease, ReleaseTarget};
use Doctrine\DBAL\Connection;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\{InputArgument, InputInterface, InputOption};
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\DependencyInjection\Attribute\{Autowire, When};

#[When(env: 'prod')]
#[AsCommand(name: 'app:property:release', description: 'Preview the private 5aLia transfer or subsequent property backfill.')]
final class PropertyReleaseCommand extends Command
{
    public function __construct(
        private readonly Connection $db,
        #[Autowire(service: ProductionStorage::class)] private readonly ReleaseTarget $target,
        #[Autowire('%kernel.project_dir%/var/private/property-release')] private readonly string $directory,
    ) {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addArgument('operation', InputArgument::REQUIRED, 'pilot or backfill')
            ->addOption('target', null, InputOption::VALUE_REQUIRED, 'Must be production')
            ->addOption('database', null, InputOption::VALUE_REQUIRED, 'Independently confirmed database name')
            ->addOption('sha256', null, InputOption::VALUE_REQUIRED, 'Approved SHA-256 of the private pilot.zip')
            ->addOption('apply', null, InputOption::VALUE_NONE, 'Write only the separately approved operation')
            ->addOption('approve', null, InputOption::VALUE_REQUIRED, 'Exact approval digest from the reviewed preview');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $operation = $input->getArgument('operation');
        $database = $input->getOption('database');
        $sha = $input->getOption('sha256');
        $apply = $input->getOption('apply');
        $approval = $input->getOption('approve');
        $digest = static fn ($value) => is_string($value) && preg_match('/^[a-f0-9]{64}$/D', $value);
        if (PHP_SAPI !== 'cli' || !in_array($operation, ['pilot','backfill'], true)
            || $input->getOption('target') !== 'production' || !$database || !$digest($sha)
            || ($apply ? !$digest($approval) : $approval !== null)) {
            $output->writeln('Invalid release arguments. Preview first. Apply requires a separate approval digest.');
            return self::INVALID;
        }

        $locked = false;
        $stage = 'private package';
        try {
            $path = $this->directory.'/pilot.zip';
            if (!is_dir($this->directory) || is_link($this->directory) || !is_file($path)
                || (fileperms($this->directory) & 0077) || (fileperms($path) & 0077)) {
                throw new \LogicException();
            }
            $package = PropertyPackage::open($path, $sha);
            $stage = 'database and production role';
            if ($this->db->isTransactionActive()) throw new \LogicException();
            $objects = $this->target->releaseObjects($database);
            if ($this->db->fetchOne('SELECT DATABASE()') !== $database) throw new \LogicException();
            $server = $this->db->fetchOne('SELECT @@server_uuid');
            if (!$server) throw new \LogicException();
            $stage = 'exclusive release lock';
            $locked = (int) $this->db->fetchOne("SELECT GET_LOCK('hausin.property.release',0)") === 1;
            if (!$locked) throw new \LogicException();

            $stage = 'migration ledger and recovery queues';
            foreach (['20261227000400','20261227000500','20261227000600'] as $version) {
                if (!$this->db->fetchOne('SELECT 1 FROM doctrine_migration_versions WHERE version=?',
                    ['DoctrineMigrations\\Version'.$version])) throw new \LogicException();
            }
            $health = MediaRecovery::report($this->db);
            unset($health['assets'], $health['variants']);
            if (array_sum($health)) throw new \LogicException();

            $stage = 'creator identities';
            $creators = [];
            foreach (array_unique(array_column($package->data['assets'], 'creator')) as $id) {
                $user = $this->db->fetchAssociative('SELECT email,roles FROM user WHERE id=? AND is_enabled=1', [$id]);
                if (!$user || !$user['email']) throw new \LogicException();
                $roles = json_decode($user['roles'], true, 16, JSON_THROW_ON_ERROR);
                if (!in_array('ROLE_ADMIN', $roles, true) || in_array('ROLE_POWER_AUTOMATE', $roles, true)) {
                    throw new \LogicException();
                }
                $creators[$id] = $user;
            }

            $stage = 'pilot parents, existing metadata and files';
            $pilot = new PropertyRelease($this->db, $objects);
            $state = $pilot->run($package);
            $plan = null;
            if ($operation === 'backfill') {
                $stage = 'verified pilot required before backfill';
                if ($state !== 'verified') throw new \LogicException();
                $stage = 'backfill preview';
                $properties = new ExistingProperties($this->db);
                $plan = $properties->run();
                $state = $plan['eligible'] || $plan['condos'] ? 'ready' : 'complete';
            }
            $result = ['operation'=>$operation, 'database'=>$database, 'server'=>$server,
                'sha256'=>$sha, 'creatorIds'=>array_keys($creators), 'state'=>$state, 'plan'=>$plan];
            $token = hash('sha256', json_encode(['property-release-v1', $result, $creators], JSON_THROW_ON_ERROR));
            if ($apply) {
                $stage = 'approval or changed preview';
                if ($state !== 'ready' || !hash_equals($token, $approval)) throw new \LogicException();
                $stage = 'write or verification. Inspect committed state and recovery queues before retry';
                if ($operation === 'pilot') {
                    $result['state'] = $pilot->run($package, true);
                } else {
                    $properties->run(true, $plan['digest']);
                    $result['state'] = 'applied';
                }
            } elseif ($state === 'ready') {
                $result['approval'] = $token;
            }
            $output->writeln(json_encode($result, JSON_THROW_ON_ERROR), OutputInterface::OUTPUT_RAW);
            return self::SUCCESS;
        } catch (\Throwable) {
            $output->writeln('Stopped at '.$stage.'.');
            return self::FAILURE;
        } finally {
            if ($locked) {
                try {
                    $this->db->fetchOne("SELECT RELEASE_LOCK('hausin.property.release')");
                } catch (\Throwable) {
                    $this->db->close();
                }
            }
        }
    }
}

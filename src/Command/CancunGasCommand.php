<?php

declare(strict_types=1);

namespace App\Command;

use App\Communications\{AdministrationGraph, UtilitiesDelta};
use App\Service\{CancunGas, Cfe, GigNet, NotificationStore, SoftwareExpense, Totalplay, UtilityPreview};
use Doctrine\DBAL\Connection;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\{InputArgument, InputInterface, InputOption};
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\DependencyInjection\Attribute\{Autowire, When};
use Symfony\Component\HttpClient\HttpClient;
use Symfony\Component\Process\Process;

#[When(env: 'dev')]
#[When(env: 'prod')]
#[AsCommand(name: 'app:utilities:sync', aliases: ['app:dev:cancun-gas'], description: 'Preview or import Administration Utilities and Software statements.')]
final class CancunGasCommand extends Command
{
    public function __construct(
        private readonly Connection $db,
        private readonly NotificationStore $store,
        #[Autowire('%kernel.project_dir%/var/private/cancun-gas.json')] private readonly string $config,
        #[Autowire('%env(int:DASHBOARD_NOTIFICATION_ADMIN_USER_ID)%')] private readonly int $recipient,
        #[Autowire('%kernel.debug%')] private readonly bool $debug = true,
        #[Autowire('%kernel.environment%')] private readonly string $environment = 'dev',
    ) {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addArgument('eml', InputArgument::OPTIONAL, 'Local .eml file')
            ->addOption('utilities', null, InputOption::VALUE_NONE, 'Preview all eligible utility and software imports and production read decisions unless --apply is specified')
            ->addOption('apply', null, InputOption::VALUE_NONE, 'Import notifications')
            ->addOption('mark-read', null, InputOption::VALUE_NONE, 'Production only: acknowledge processed mail');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $path = $input->getArgument('eml');
        $live = $input->getOption('utilities');
        $prod = $this->environment === 'prod';
        $markRead = $input->getOption('mark-read');
        if (($markRead && (!$prod || !$live || !$input->getOption('apply'))) || ($prod && !$live)) {
            $output->writeln('Marking read requires production --utilities --apply. Files are dev only.');
            return self::INVALID;
        }
        if ($live === ($path !== null) || ($live && $this->debug)) {
            $output->writeln('Choose one local .eml file or --utilities --no-debug.');
            return self::INVALID;
        }
        if (!is_file($this->config) || (!$live && (!is_file($path) || !is_readable($path) || filesize($path) > 2000000))) {
            $output->writeln('Check var/private/cancun-gas.json and the local email file (2 MB maximum).');
            return self::FAILURE;
        }
        $settings = json_decode(file_get_contents($this->config), true);
        if (!is_string($settings['forwarder'] ?? null) || !is_array($settings['contracts'] ?? null) || !is_array($settings['totalplay'] ?? []) || !is_array($settings['gignet'] ?? [])) {
            $output->writeln('Configure the forwarder and contract list.');
            return self::FAILURE;
        }
        if (!$prod && ($live || $input->getOption('apply')) && !$this->localDatabase()) {
            $output->writeln('Expected the local owners2_dev database.');
            return self::FAILURE;
        }
        if ($live) {
            return $this->sync($settings, $input->getOption('apply'), $markRead, $output);
        }
        $decoder = new Process(['python3', '-I', dirname(__DIR__, 2).'/scripts/cancun_gas_eml.py']);
        $decoder->setInput(file_get_contents($path));
        if ($decoder->run() !== 0) {
            $output->writeln('Cannot decode a dated HTML message from a single sender.');
            return self::FAILURE;
        }
        try {
            $mail = json_decode($decoder->getOutput(), true, flags: JSON_THROW_ON_ERROR);
            if (strtolower($mail['from']) === Cfe::SENDER && !$this->localDatabase()) {
                $output->writeln('CFE lookup requires the local owners2_dev database.');
                return self::FAILURE;
            }
            $events = $this->parse($mail, $settings);
        } catch (\InvalidArgumentException $e) {
            $output->writeln($e->getMessage());
            return self::FAILURE;
        }
        foreach ($events as $event) {
            $output->writeln(match ($event['source']) {
                'gignet' => 'GigNet '.$event['due_label'].' · '.$event['amount_label'].' MXN, payment link validated, unit '.($event['unit_id'] ?? '(Unknown)'),
                'cfe' => 'CFE PDF validated, unit '.($event['unit_id'] ?? '(Unknown)'),
                'totalplay' => $event['due_label'].' · '.$event['amount_label'].' MXN, statement link validated.',
                default => 'Contract ending '.substr($event['contract'], -4).': two matching receipt links.',
            });
            if ($input->getOption('apply')) {
                [$status, $result] = $this->store->import($event, $this->recipient);
                $output->writeln('Notification: '.$result['status']);
                if ($status >= 300) return self::FAILURE;
            }
        }
        if (!$input->getOption('apply')) $output->writeln('Preview only.');
        return self::SUCCESS;
    }

    private function localDatabase(): bool
    {
        $params = $this->db->getParams();
        return ($params['host'] ?? '') === '127.0.0.1' && (int) ($params['port'] ?? 0) === 3308
            && ($params['dbname'] ?? '') === 'owners2_dev' && empty($params['unix_socket'])
            && $this->db->fetchOne('SELECT DATABASE()') === 'owners2_dev';
    }

    private function parse(array $mail, array $settings, bool $software = false): array
    {
        if ($software) {
            return [$this->store->softwareExpense($mail) ?? throw new \InvalidArgumentException('Unresolved software invoice. Review the message and prior notifications.')];
        }
        return match (strtolower($mail['from'] ?? '')) {
            GigNet::SENDER => [GigNet::parse($mail, $settings['gignet'] ?? [])],
            Cfe::SENDER => Cfe::parse($mail, Cfe::mapping(
                $this->db->fetchAllAssociative('SELECT id, cfe_reference FROM unit WHERE cfe = 1 AND cfe_reference IS NOT NULL'),
                $settings['cfe'] ?? []
            )),
            Totalplay::SENDER => [Totalplay::parse($mail, $settings['totalplay'] ?? [])],
            default => [CancunGas::parse($mail, $settings['forwarder'], $settings['contracts'])],
        };
    }

    private static function acknowledgementOnly(array $mail): bool
    {
        return strtolower($mail['from']) === Totalplay::SECOND_SENDER
            && !strcasecmp($mail['subject'], 'Estado de Cuenta TOTALPLAY');
    }

    private function previewMailbox(
        \Symfony\Contracts\HttpClient\HttpClientInterface $http,
        #[\SensitiveParameter] string $token, array $settings, OutputInterface $output, ?array $providers,
    ): int {
        $software = $providers !== null;
        // Request the same candidates and isRead metadata as production, starting at activation.
        // No state file, write lock, import, or acknowledgement path is reachable here.
        $folder = $software ? AdministrationGraph::softwareFolder($http, $token) : AdministrationGraph::utilities($http, $token);
        $messages = UtilitiesDelta::changes($http, $token, $folder, $settings['forwarder'], null, true, $providers);
        $preview = new UtilityPreview($this->store, $this->recipient, $software);
        foreach ($messages as $mail) {
            try {
                $events = self::acknowledgementOnly($mail) ? [] : $this->parse($mail, $settings, $software);
            } catch (\InvalidArgumentException) {
                $events = null;
            }
            $preview->record($mail, $events);
        }
        $report = $preview->report() + ['folder' => $software ? 'Software' : 'Utilities'];
        if ($software) $report['enabled_providers'] = $providers;
        $output->writeln(json_encode($report, JSON_THROW_ON_ERROR));
        return $report['total']['rejected'] || $report['total']['blocked'] ? self::FAILURE : self::SUCCESS;
    }

    private function sync(array $settings, bool $apply, bool $markRead, OutputInterface $output): int
    {
        try {
            if ($apply) {
                $lock = fopen(dirname($this->config).'/utilities-delta-'.$this->environment.'.json.lock', 'c');
                if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
                    throw new \RuntimeException('Utilities check already running.');
                }
            }
            $http = HttpClient::create(['max_duration' => 25]);
            $token = AdministrationGraph::authenticate($http, getenv('HOME').'/.config/hausin/email-automation');
            return $this->processFolders($http, $token, $settings, $apply, $markRead, $output);
        } catch (\Throwable $e) {
            // Transport and database error messages can contain private URLs.
            $output->writeln('Utilities check failed: '.get_class($e).' ('.(int) $e->getCode().')');
            return self::FAILURE;
        }
    }

    private function processFolders(
        \Symfony\Contracts\HttpClient\HttpClientInterface $http,
        #[\SensitiveParameter] string $token, array $settings, bool $apply, bool $markRead, OutputInterface $output,
    ): int {
        $result = self::SUCCESS;
        foreach (['Utilities' => false, 'Software' => true] as $name => $software) {
            $path = $apply ? dirname($this->config).'/'.strtolower($name).'-delta-'.$this->environment.'.json' : null;
            try {
                if ($this->processMailbox($http, $token, $settings, $apply, $markRead, $output, $path, $software) !== self::SUCCESS) {
                    $result = self::FAILURE;
                }
            } catch (\Throwable $e) {
                $output->writeln($name.' check failed: '.get_class($e).' ('.(int) $e->getCode().')');
                $result = self::FAILURE;
            }
        }
        return $result;
    }

    private function processMailbox(
        \Symfony\Contracts\HttpClient\HttpClientInterface $http,
        #[\SensitiveParameter] string $token,
        array $settings, bool $apply, bool $markRead, OutputInterface $output, ?string $statePath = null, bool $software = false,
    ): int {
        $providers = $software ? SoftwareExpense::enabledProviders($settings) : null;
        // Software switches must not invalidate the Utilities checkpoint.
        unset($settings['software_providers']);
        if ($providers === []) {
            $output->writeln(json_encode(['folder'=>'Software', 'enabled_providers'=>[], 'preview'=>!$apply, 'sync'=>'disabled'], JSON_THROW_ON_ERROR));
            return self::SUCCESS;
        }
        if (!$apply) return $this->previewMailbox($http, $token, $settings, $output, $providers);
        $markRead = $markRead && $apply && $this->environment === 'prod' && !$this->debug;
        $counts = ['matched' => 0, 'created' => 0, 'duplicate' => 0, 'resolved' => 0, 'ignored' => 0, 'rejected' => 0];
        if ($software) $counts['enabled_providers'] = $providers;
        $units = [];
        $pending = [];
        if ($statePath !== null) {
            $folder = $software ? AdministrationGraph::softwareFolder($http, $token) : AdministrationGraph::utilities($http, $token);
            $references = $software ? [] : $this->db->fetchAllAssociative('SELECT id, cfe_reference FROM unit WHERE cfe = 1 AND cfe_reference IS NOT NULL ORDER BY id');
            $key = hash('sha256', json_encode([UtilitiesDelta::ACTIVATION, $this->environment, $markRead, $folder, $providers ?? $settings, $references, $this->recipient], JSON_THROW_ON_ERROR));
            $state = is_file($statePath) ? json_decode(file_get_contents($statePath), true) : null;
            $cursor = ($state['key'] ?? null) === $key ? ($state['cursor'] ?? null) : null;
            $counts['sync'] = $cursor === null ? 'initial' : 'delta';
            $messages = UtilitiesDelta::changes($http, $token, $folder, $settings['forwarder'], $cursor, $markRead, $providers);
        } else {
            $messages = AdministrationGraph::receipts($http, $token, $settings['forwarder'], true, $markRead);
        }
        foreach ($messages as $mail) {
            ++$counts['matched'];
            if ($markRead && self::acknowledgementOnly($mail)) {
                ++$counts['ignored'];
                if ($mail['isRead'] === false) $pending[] = ['folder' => $mail['folder'], 'id' => $mail['id'], 'isRead' => false];
                continue;
            }
            try {
                $events = $this->parse($mail, $settings, $software);
            } catch (\InvalidArgumentException $e) {
                ++$counts['rejected'];
                $output->writeln($e->getMessage());
                continue;
            }
            $mapped = true;
            foreach ($events as $event) {
                if (!$software && $event['unit_id'] === null) {
                    $mapped = false;
                    $counts['unmapped'] = ($counts['unmapped'] ?? 0) + 1;
                } elseif (!$software) {
                    $units[$event['unit_id']] = true;
                }
                if ($apply) {
                    [$status, $result] = $this->store->import($event, $this->recipient);
                    if ($status >= 300) {
                        $output->writeln('Notification failed: '.$result['status']);
                        return self::FAILURE;
                    }
                    ++$counts[$result['status']];
                }
            }
            if ($markRead && $mapped && $mail['isRead'] === false) {
                $pending[] = ['folder' => $mail['folder'], 'id' => $mail['id'], 'isRead' => false];
            }
        }
        // Finish pagination and local imports even if Graph refuses an acknowledgement.
        foreach ($pending as $message) {
            try {
                AdministrationGraph::markRead($http, $token, $message);
            } catch (\Throwable) {
                $counts['read_failed'] = ($counts['read_failed'] ?? 0) + 1;
            }
        }
        if ($statePath !== null && !$counts['rejected'] && empty($counts['read_failed'])) {
            $data = json_encode(['key'=>$key, 'cursor'=>$messages->getReturn()], JSON_THROW_ON_ERROR);
            $tmp = tempnam(dirname($statePath), 'utilities-');
            if (!$tmp || file_put_contents($tmp, $data) !== strlen($data) || !rename($tmp, $statePath)) {
                if ($tmp && is_file($tmp)) unlink($tmp);
                throw new \RuntimeException('Failed to save Utilities checkpoint.');
            }
        }
        $output->writeln(json_encode($counts + ['folder' => $software ? 'Software' : 'Utilities', 'units' => array_keys($units), 'preview' => !$apply], JSON_THROW_ON_ERROR));
        return ($counts['rejected'] || !empty($counts['read_failed'])) ? self::FAILURE : self::SUCCESS;
    }
}

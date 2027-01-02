<?php

declare(strict_types=1);

namespace App\Command;

use App\Communications\AdministrationGraph;
use App\Service\{NotificationStore, SoftwareExpense, UtilityPreview};
use Doctrine\DBAL\Connection;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\{InputInterface, InputOption};
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\DependencyInjection\Attribute\{Autowire, When};
use Symfony\Component\HttpClient\HttpClient;

#[When(env: 'dev')]
#[AsCommand(name: 'app:dev:software-expenses', description: 'Preview recurring software invoices or import into local development.')]
final class SoftwareExpenseCommand extends Command
{
    public function __construct(
        private readonly Connection $db,
        private readonly NotificationStore $store,
        #[Autowire('%kernel.project_dir%/var/private/cancun-gas.json')] private readonly string $config,
        #[Autowire('%env(int:DASHBOARD_NOTIFICATION_ADMIN_USER_ID)%')] private readonly int $recipient,
        #[Autowire('%kernel.debug%')] private readonly bool $debug,
    ) {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addOption('apply', null, InputOption::VALUE_NONE, 'Create development notifications');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $db = $this->db->getParams();
        if ($this->debug || ($db['host'] ?? '') !== '127.0.0.1' || (int) ($db['port'] ?? 0) !== 3308
            || ($db['dbname'] ?? '') !== 'owners2_dev' || !empty($db['unix_socket'])
            || $this->db->fetchOne('SELECT DATABASE()') !== 'owners2_dev') {
            $output->writeln('Requires local owners2_dev with --no-debug.');
            return self::FAILURE;
        }

        $apply = $input->getOption('apply');
        $output->writeln($apply ? 'Local import' : 'Preview only');
        try {
            $settings = json_decode(file_get_contents($this->config), true, flags: JSON_THROW_ON_ERROR);
            $providers = SoftwareExpense::enabledProviders($settings);
            $output->writeln('Enabled providers: '.(implode(', ', $providers) ?: 'none'));
            if (!$providers) return self::SUCCESS;
            $http = HttpClient::create(['max_duration' => 25]);
            $token = AdministrationGraph::authenticate($http, getenv('HOME').'/.config/hausin/email-automation');
            $count = 0;
            $rejected = 0;
            $preview = new UtilityPreview($this->store, $this->recipient, true);
            foreach (AdministrationGraph::software($http, $token, $settings) as $mail) {
                if (!SoftwareExpense::matches($mail['from'], $mail['subject'])) continue;
                $event = $this->store->softwareExpense($mail);
                if (!$event) {
                    ++$rejected;
                    continue;
                }
                ++$count;
                if ($apply) {
                    [$code, $result] = $this->store->import($event, $this->recipient);
                    $status = $result['status'];
                    if ($code >= 300) $status = 'blocked';
                } else {
                    $status = $preview->softwareDecision($event);
                }
                $output->writeln($event['provider'].' | '.$event['summary'].' | '.$status);
                if ($status === 'blocked') return self::FAILURE;
            }
            $output->writeln('Matched invoices: '.$count);
            $output->writeln('Rejected invoices: '.$rejected);
            return $rejected ? self::FAILURE : self::SUCCESS;
        } catch (\Throwable $e) {
            $output->writeln('Software check failed: '.get_class($e).' ('.(int) $e->getCode().')');
            return self::FAILURE;
        }
    }
}

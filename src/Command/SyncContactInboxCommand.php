<?php
namespace App\Command;

use App\Communications\{ContactGraph, ContactInbox};
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\HttpClient\HttpClient;
use Symfony\Component\HttpKernel\KernelInterface;

#[AsCommand(name: 'app:communications:sync-inbox', description: 'Import up to ten contact Inbox pages without changing Outlook.')]
final class SyncContactInboxCommand extends Command
{
    public function __construct(private ContactInbox $inbox, private KernelInterface $kernel)
    {
        parent::__construct();
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $directory = getenv('HAUSIN_GRAPH_DIRECTORY');
        $since = getenv('HAUSIN_GRAPH_SINCE_UTC');
        $date = \DateTimeImmutable::createFromFormat('!Y-m-d', (string)$since, new \DateTimeZone('UTC'));
        if ($this->kernel->isDebug() || getenv('HAUSIN_GRAPH_IMPORT') !== '1'
            || !$directory || !str_starts_with($directory,'/') || !$date || $date->format('Y-m-d') !== $since
            || $date->getTimestamp() > time()) {
            $output->writeln('Import disabled. Check debug mode and Communications settings.');
            return Command::FAILURE;
        }

        try {
            // Keep authentication and correspondence out of the Symfony HTTP profiler.
            $http = HttpClient::create(['max_duration'=>30]);
            $token = ContactGraph::authenticate($http,$directory);
            for ($i=0; $i<10; ++$i) {
                if (!$this->inbox->page($http,$token,$date->getTimestamp())) {
                    $output->writeln('Inbox caught up.');
                    return Command::SUCCESS;
                }
            }
            $output->writeln('Page limit reached. Resume from the stored checkpoint.');
            return Command::SUCCESS;
        } catch (\Throwable $error) {
            $output->writeln('Import stopped at last committed page. '.get_class($error).' ('.(int)$error->getCode().')');
            return Command::FAILURE;
        }
    }
}

<?php
namespace App\Command;

use App\Service\CompletionNotificationDispatcher;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;

#[AsCommand(name: 'app:deliver-completion-notifications', description: 'Retry pending completion notifications when enabled.')]
final class DeliverCompletionNotificationsCommand extends Command
{
    public function __construct(private CompletionNotificationDispatcher $dispatcher) { parent::__construct(); }
    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $output->writeln('Delivered: '.$this->dispatcher->dispatch());
        return Command::SUCCESS;
    }
}

<?php

declare(strict_types=1);

namespace App\Command;

use App\Service\PublishedReviewRatings;
use Doctrine\DBAL\Connection;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;

#[AsCommand(name: 'app:reviews:backfill-published', description: 'Preview missing permanent ratings from published Airbnb notifications')]
final class BackfillPublishedRatingsCommand extends Command
{
    public function __construct(private readonly Connection $db, private readonly PublishedReviewRatings $ratings)
    {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addOption('apply-to', null, InputOption::VALUE_REQUIRED, 'Insert missing ratings only in this exact database name');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $target = $input->getOption('apply-to');
        $database = $this->db->fetchOne('SELECT DATABASE()');
        if ($target !== null && (!$database || $target !== $database)) {
            $output->writeln('<error>Database name mismatch. No changes made.</error>');
            return Command::FAILURE;
        }
        $apply = $target !== null;
        $output->writeln(($apply ? 'Apply' : 'Preview').' on '.$database);
        $counts = $this->ratings->backfill($apply);
        $output->writeln(json_encode($counts, JSON_THROW_ON_ERROR));
        return $counts['invalid'] || $counts['conflicts'] ? Command::FAILURE : Command::SUCCESS;
    }
}

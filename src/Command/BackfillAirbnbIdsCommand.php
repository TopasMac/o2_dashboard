<?php

namespace App\Command;

use App\Service\ICal\AirbnbListingId;
use Doctrine\DBAL\Connection;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;

#[AsCommand(name: 'app:backfill-airbnb-ids', description: 'Preview missing unit listing IDs from Airbnb calendars, including inactive units')]
final class BackfillAirbnbIdsCommand extends Command
{
    public function __construct(private readonly Connection $db)
    {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addOption('apply', null, InputOption::VALUE_NONE, 'Fill blank IDs only');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $apply = $input->getOption('apply');

        return $this->db->transactional(function (Connection $db) use ($apply, $output): int {
            $rows = $db->fetchAllAssociative('SELECT id, airbnb_id, airbnb_ical FROM unit ORDER BY id'.($apply ? ' FOR UPDATE' : ''));
            $seen = $pending = [];
            $missing = $unsupported = 0;
            foreach ($rows as $row) {
                $id = $row['id'];
                $stored = trim((string) $row['airbnb_id']);
                $url = trim((string) $row['airbnb_ical']);
                $derived = AirbnbListingId::fromCalendar($url);
                if ($derived === null) {
                    if ($url === '') {
                        ++$missing;
                    } else {
                        ++$unsupported;
                    }
                } elseif ($stored === '') {
                    $pending[$id] = $derived;
                } elseif ($stored !== $derived) {
                    $output->writeln("Conflicting listing ID on unit $id. No changes.");
                    return Command::FAILURE;
                }

                $key = $derived ?? $stored;
                if ($key === '') {
                    continue;
                }
                if (isset($seen[$key])) {
                    $output->writeln("Duplicate listing on units {$seen[$key]} and $id. No changes.");
                    return Command::FAILURE;
                }
                $seen[$key] = $id;
            }

            if ($apply) {
                foreach ($pending as $id => $listing) {
                    $db->update('unit', ['airbnb_id' => $listing], ['id' => $id]);
                }
            }
            $output->writeln(sprintf('%s %d IDs. No URL: %d. Unsupported URL: %d.', $apply ? 'Filled' : 'Would fill', count($pending), $missing, $unsupported));

            return Command::SUCCESS;
        });
    }
}

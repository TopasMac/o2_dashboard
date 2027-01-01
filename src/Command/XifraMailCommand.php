<?php

declare(strict_types=1);

namespace App\Command;

use App\Service\XifraMail;
use Doctrine\DBAL\Connection;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\{InputArgument, InputInterface, InputOption};
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\DependencyInjection\Attribute\When;

#[When(env: 'dev')]
#[AsCommand(name: 'app:dev:xifra-mail', description: 'Inspect, retry or explicitly resend one dev Xifra notice to Mailpit.')]
final class XifraMailCommand extends Command
{
    public function __construct(private readonly Connection $db, private readonly XifraMail $mailer)
    {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addArgument('booking', InputArgument::REQUIRED, 'Booking ID')
            ->addOption('retry', null, InputOption::VALUE_NONE, 'Retry an unsent notice')
            ->addOption('resend', null, InputOption::VALUE_NONE, 'Repeat a previously successful Mailpit delivery');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $booking = $input->getArgument('booking');
        $retry = $input->getOption('retry');
        $resend = $input->getOption('resend');
        if (!ctype_digit($booking) || ($retry && $resend)) return self::INVALID;
        $row = $this->db->fetchAssociative("SELECT id,title,payload FROM notification
            WHERE source='owners2' AND notification_type='front_desk_booking' AND external_id=?", [$booking]);
        if (!$row || empty(json_decode($row['payload'], true)['xifra_mailpit'])) {
            $output->writeln('No dev Xifra notice for this booking.');
            return self::FAILURE;
        }
        $output->writeln($row['title']);
        if (!$retry && !$resend) return self::SUCCESS;
        if (!$this->mailer->deliver((int)$row['id'], $retry, $resend)) {
            $output->writeln('No message submitted. Check notice status and current booking details.');
            return self::FAILURE;
        }
        $output->writeln('Submitted to local Mailpit.');
        return self::SUCCESS;
    }
}

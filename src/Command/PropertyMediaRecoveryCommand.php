<?php

declare(strict_types=1);

namespace App\Command;

use App\Service\PropertyConfiguration\LocalConfiguration;
use App\Service\Storage\{DevelopmentSession,MediaRecovery,ProductionS3,ProductionStorage};
use Doctrine\DBAL\Connection;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\{InputInterface,InputOption};
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

#[AsCommand(name:'app:property-media:recovery', description:'Report private photo queue health. No file access by default.')]
final class PropertyMediaRecoveryCommand extends Command
{
    public function __construct(
        private readonly Connection $db,
        #[Autowire('%kernel.environment%')] private readonly string $environment,
        #[Autowire('%kernel.project_dir%/var/private/property-photos')] private readonly string $directory,
        private readonly ?LocalConfiguration $local = null,
        private readonly ?ProductionStorage $production = null,
    ) {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addOption('verify',null,InputOption::VALUE_NONE,'Read and verify all active and archived variants.')
            ->addOption('retry',null,InputOption::VALUE_NONE,'Remove only due unreferenced uploads and committed deletions.')
            ->addOption('target',null,InputOption::VALUE_REQUIRED,'Required for file access: development or production.')
            ->addOption('limit',null,InputOption::VALUE_REQUIRED,'Maximum jobs to retry (1–100).','20');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $verify = $input->getOption('verify');
        $retry = $input->getOption('retry');
        $target = match ($this->environment) {
            'dev'=>'development', 'prod'=>'production', default=>null,
        };
        $limit = filter_var($input->getOption('limit'),FILTER_VALIDATE_INT,['options'=>['min_range'=>1,'max_range'=>100]]);
        if (!$target || !$limit || ($verify && $retry)
            || (($verify || $retry || $input->getOption('target') !== null) && $input->getOption('target') !== $target)) {
            $output->writeln('<error>Check mode, job limit and explicit environment target. No files accessed.</error>');
            return Command::INVALID;
        }
        try {
            if ($target === 'development' && $this->local) {
                $this->local->checkTarget();
                $marker = $this->directory.'/development-s3.enabled';
                if (!is_file($this->directory.'/mysql.enabled') || !is_file($marker)
                    || !$this->db->fetchOne("SELECT 1 FROM media_import WHERE state='ready' AND generation=?",
                        [trim(file_get_contents($marker))])) {
                    throw new \LogicException('Unmatched library.');
                }
            } elseif ($target === 'production' && $this->production) {
                $this->production->requireEnabled();
            } else {
                throw new \LogicException('Storage unavailable.');
            }
            $result = [];
            $report = MediaRecovery::report($this->db);
            if ($verify || ($retry && ($report['overdue_uploads'] || $report['overdue_deletions']))) {
                $objects = $target === 'development' ? DevelopmentSession::open() : ProductionS3::open($this->production);
                $recovery = new MediaRecovery($this->db,$objects);
                $result = $verify ? $recovery->verify() : $recovery->retry($limit);
                $report = MediaRecovery::report($this->db);
            }
            $output->writeln(json_encode(['target'=>$target]+$report+$result,JSON_THROW_ON_ERROR));
            return (($result['failed'] ?? 0) || $report['incomplete'] || $report['unqueued'] || $report['failed_jobs'])
                ? Command::FAILURE : Command::SUCCESS;
        } catch (\Throwable) {
            $output->writeln('<error>Recovery stopped. Check environment, schema, library identity and role availability.</error>');
            return Command::FAILURE;
        }
    }
}

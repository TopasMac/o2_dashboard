<?php

declare(strict_types=1);

namespace App\Command;

use App\Entity\User;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface;

#[AsCommand(name: 'app:provision-power-automate-user', description: 'Create the restricted Power Automate account with a generated password saved to a private file')]
class ProvisionPowerAutomateUserCommand extends Command
{
    public const EMAIL = 'powerautomate@myhausin.com';

    public function __construct(
        private EntityManagerInterface $em,
        private UserPasswordHasherInterface $hasher,
        #[Autowire('%kernel.project_dir%')] private string $projectDir,
    ) {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this->addOption('credentials-file', null, InputOption::VALUE_REQUIRED, 'New private JSON file outside the repository; never overwritten');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $path = $input->getOption('credentials-file');
        $directory = is_string($path) && $path !== '' ? realpath(dirname($path)) : false;
        $project = realpath($this->projectDir);
        if (!$directory || !$project || $directory === $project || str_starts_with($directory, $project.DIRECTORY_SEPARATOR)) {
            $output->writeln('<error>Provide --credentials-file in an existing directory outside the repository.</error>');
            return Command::INVALID;
        }
        if ($this->em->getRepository(User::class)->findOneBy(['email' => self::EMAIL])) {
            $output->writeln('<error>Account already exists. No credentials, roles, or account state were changed.</error>');
            return Command::FAILURE;
        }

        $user = (new User())->setEmail(self::EMAIL)->setName('Power Automate integration')->setRoles(['ROLE_POWER_AUTOMATE'])->setIsEnabled(true);
        $password = bin2hex(random_bytes(32));
        $user->setPassword($this->hasher->hashPassword($user, $password));
        $oldUmask = umask(0077);
        try {
            $handle = @fopen($path, 'x');
        } finally {
            umask($oldUmask);
        }
        if ($handle === false) {
            $output->writeln('<error>Cannot create a new credentials file; no account created.</error>');
            return Command::FAILURE;
        }
        try {
            $contents = json_encode(['email' => self::EMAIL, 'password' => $password], JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR)."\n";
            if (!chmod($path, 0600) || fwrite($handle, $contents) !== strlen($contents) || !fflush($handle)) {
                throw new \RuntimeException('Credentials could not be saved securely.');
            }
            fclose($handle);
            $handle = null;
            $this->em->persist($user);
            $this->em->flush();
        } catch (\Throwable) {
            if (is_resource($handle)) fclose($handle);
            unlink($path);
            $output->writeln('<error>Provisioning failed; credentials file removed. Check account state before retrying.</error>');
            return Command::FAILURE;
        }
        $output->writeln('<info>Restricted Power Automate account created. Credentials are in the private file; no password was printed.</info>');
        return Command::SUCCESS;
    }
}

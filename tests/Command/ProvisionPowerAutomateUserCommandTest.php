<?php

declare(strict_types=1);

namespace App\Tests\Command;

use App\Command\ProvisionPowerAutomateUserCommand;
use App\Entity\User;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\EntityRepository;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Tester\CommandTester;
use Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface;

final class ProvisionPowerAutomateUserCommandTest extends TestCase
{
    public function testCreatesOnlyRestrictedAccountAndWritesPrivateCredentials(): void
    {
        $path = sys_get_temp_dir().'/pa-test-'.bin2hex(random_bytes(8)).'.json';
        $em = $this->createMock(EntityManagerInterface::class);
        $repository = $this->createMock(EntityRepository::class);
        $repository->expects(self::once())->method('findOneBy')->with(['email' => 'powerautomate@myhausin.com'])->willReturn(null);
        $em->method('getRepository')->willReturn($repository);
        $hasher = $this->createMock(UserPasswordHasherInterface::class);
        $generated = null;
        $hasher->expects(self::once())->method('hashPassword')->willReturnCallback(function (User $user, string $password) use (&$generated) {
            $generated = $password;
            return password_hash($password, PASSWORD_BCRYPT, ['cost' => 4]);
        });
        $em->expects(self::once())->method('persist')->with(self::callback(function (User $user) use (&$generated) {
            self::assertSame('powerautomate@myhausin.com', $user->getEmail());
            self::assertSame(['ROLE_POWER_AUTOMATE', 'ROLE_USER'], $user->getRoles());
            self::assertTrue(password_verify($generated, $user->getPassword()));
            return true;
        }));
        $em->expects(self::once())->method('flush');
        $tester = new CommandTester(new ProvisionPowerAutomateUserCommand($em, $hasher, dirname(__DIR__, 2)));
        try {
            self::assertSame(Command::SUCCESS, $tester->execute(['--credentials-file' => $path]));
            $credentials = json_decode(file_get_contents($path), true, flags: JSON_THROW_ON_ERROR);
            self::assertSame('powerautomate@myhausin.com', $credentials['email']);
            self::assertSame($generated, $credentials['password']);
            self::assertSame(64, strlen($generated));
            self::assertSame(0600, fileperms($path) & 0777);
            self::assertStringNotContainsString($generated, $tester->getDisplay());
        } finally {
            if (file_exists($path)) unlink($path);
        }
    }

    public function testExistingAccountIsNeverReassignedOrReset(): void
    {
        $em = $this->createMock(EntityManagerInterface::class);
        $repo = $this->createMock(EntityRepository::class);
        $repo->method('findOneBy')->willReturn((new User())->setRoles(['ROLE_ADMIN']));
        $em->method('getRepository')->willReturn($repo);
        $em->expects(self::never())->method('persist');
        $em->expects(self::never())->method('flush');
        $tester = new CommandTester(new ProvisionPowerAutomateUserCommand($em, $this->createMock(UserPasswordHasherInterface::class), dirname(__DIR__, 2)));
        self::assertSame(Command::FAILURE, $tester->execute(['--credentials-file' => sys_get_temp_dir().'/unused-pa-account.json']));
    }

    public function testRefusesRepositorySecretsAndExistingFiles(): void
    {
        $em = $this->createMock(EntityManagerInterface::class);
        $repo = $this->createMock(EntityRepository::class);
        $repo->method('findOneBy')->willReturn(null);
        $em->method('getRepository')->willReturn($repo);
        $em->expects(self::never())->method('persist');
        $em->expects(self::never())->method('flush');
        $tester = new CommandTester(new ProvisionPowerAutomateUserCommand($em, $this->createMock(UserPasswordHasherInterface::class), dirname(__DIR__, 2)));
        self::assertSame(Command::INVALID, $tester->execute(['--credentials-file' => dirname(__DIR__, 2).'/credentials.json']));
        $path = tempnam(sys_get_temp_dir(), 'pa-existing-');
        try {
            file_put_contents($path, 'preserve');
            self::assertSame(Command::FAILURE, $tester->execute(['--credentials-file' => $path]));
            self::assertSame('preserve', file_get_contents($path));
        } finally {
            unlink($path);
        }
    }
}

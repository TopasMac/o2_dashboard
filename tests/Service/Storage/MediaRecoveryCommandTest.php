<?php

namespace App\Tests\Service\Storage;

use App\Command\PropertyMediaRecoveryCommand;
use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Tester\CommandTester;

final class MediaRecoveryCommandTest extends TestCase
{
    public function testInvalidModesCannotReachStorage(): void
    {
        $db = $this->createMock(Connection::class);
        $db->expects(self::never())->method('fetchOne');
        foreach (['dev'=>'development','prod'=>'production'] as $environment=>$target) {
            $command = new CommandTester(new PropertyMediaRecoveryCommand($db,$environment,''));
            $other = $target === 'production' ? 'development' : 'production';
            foreach ([
                ['--retry'=>true], ['--verify'=>true], ['--target'=>$other,'--retry'=>true],
                ['--target'=>$target,'--verify'=>true,'--retry'=>true],
                ['--target'=>$target,'--retry'=>true,'--limit'=>'101'],
                ['--target'=>$target,'--retry'=>true,'--limit'=>'0'],
            ] as $options) {
                self::assertSame(Command::INVALID,$command->execute($options));
            }
        }
    }
}

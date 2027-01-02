<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Service\Storage\PrivateFiles;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use PHPUnit\Framework\TestCase;

final class LocalPhotoMigrationTest extends TestCase
{
    private string $directory;

    protected function setUp(): void
    {
        $this->directory = sys_get_temp_dir().'/photo-migrations-'.bin2hex(random_bytes(12));
        mkdir($this->directory, 0700);
    }

    protected function tearDown(): void
    {
        foreach (glob($this->directory.'/library.sqlite*') as $path) {
            unlink($path);
        }
        rmdir($this->directory);
    }

    public function testFailedUpgradeRollsBackRenameAndVersionBeforeRetry(): void
    {
        $db = (new PrivateFiles($this->directory))->db;
        $db->executeStatement('ALTER TABLE photo_guide RENAME TO condo_photo_guide');
        $db->executeStatement('PRAGMA user_version = 15');
        // Leave the existing patio row to force migration 17 to fail after the rename.
        try {
            new PrivateFiles($this->directory);
            self::fail('Expected the duplicate patio code to abort the upgrade.');
        } catch (UniqueConstraintViolationException) {
            self::assertSame(15, $db->fetchOne('PRAGMA user_version'));
            self::assertSame(0, $db->fetchOne('SELECT COUNT(*) FROM condo_photo_guide'));
        }

        $db->executeStatement("DELETE FROM room_type WHERE code='patio'");
        new PrivateFiles($this->directory);
        self::assertSame(17, $db->fetchOne('PRAGMA user_version'));
        self::assertSame(0, $db->fetchOne('SELECT COUNT(*) FROM photo_guide'));
    }

    public function testConcurrentFirstOpenRunsMigrationsOnce(): void
    {
        $code = <<<'WORKER'
            require 'vendor/autoload.php';
            class_exists(App\Service\Storage\PrivateFiles::class);
            echo "ready\n";
            fgets(STDIN);
            $db = (new App\Service\Storage\PrivateFiles($argv[1]))->db;
            exit($db->fetchOne('PRAGMA user_version') === 17 ? 0 : 1);
            WORKER;
        $workers = [];
        try {
            for ($i = 0; $i < 4; ++$i) {
                $process = proc_open([PHP_BINARY, '-r', $code, $this->directory],
                    [['pipe', 'r'], ['pipe', 'w'], ['redirect', 1]], $pipes, dirname(__DIR__, 3));
                $workers[] = [$process, $pipes];
                self::assertSame("ready\n", fgets($pipes[1]));
            }
            foreach ($workers as [, $pipes]) {
                fwrite($pipes[0], "\n");
            }
        } finally {
            foreach ($workers as [$process, $pipes]) {
                fclose($pipes[0]);
                $output[] = stream_get_contents($pipes[1]);
                fclose($pipes[1]);
                $results[] = proc_close($process);
            }
        }
        self::assertSame([0, 0, 0, 0], $results, implode("\n", $output));
        $db = (new PrivateFiles($this->directory))->db;
        self::assertSame(1, $db->fetchOne("SELECT COUNT(*) FROM room_type WHERE code='patio'"));
        self::assertSame(['photo_guide'], $db->fetchFirstColumn("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%photo_guide'"));
        self::assertSame('ok', $db->fetchOne('PRAGMA integrity_check'));
    }
}

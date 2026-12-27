<?php

namespace App\Tests\Service\Storage;

use App\Service\Storage\PrivateDisk;
use PHPUnit\Framework\TestCase;

final class PrivateDiskTest extends TestCase
{
    public function testImmutableVerifiedStorage(): void
    {
        $dir = sys_get_temp_dir().'/hausin-test-'.bin2hex(random_bytes(12));
        $disk = new PrivateDisk($dir);
        $key = str_repeat('a', 32).'-'.str_repeat('b', 32).'-original';
        $digest = hash('sha256', 'original');
        try {
            $disk->put($key, 'original');
            $disk->put($key, 'original');
            self::assertSame('original', $disk->read($key, $digest));
            self::assertSame(0600, fileperms("$dir/$key") & 0777);
            foreach (['../'.$key, '/'.$key, $key, $key.'.jpg'] as $unsafe) {
                try {
                    $disk->put($unsafe, 'different');
                    self::fail('Invalid key or overwrite accepted');
                } catch (\RuntimeException) {
                    self::assertSame('original', $disk->read($key, $digest));
                }
            }
            file_put_contents("$dir/$key", 'corrupt');
            try {
                $disk->read($key, $digest);
                self::fail('Corrupt bytes returned');
            } catch (\RuntimeException) {
                self::assertFileExists("$dir/$key");
            }
            unlink("$dir/$key");
            symlink(__FILE__, "$dir/$key");
            $this->expectException(\RuntimeException::class);
            $disk->read($key, hash_file('sha256', __FILE__));
        } finally {
            if (is_link("$dir/$key") || is_file("$dir/$key")) unlink("$dir/$key");
            rmdir($dir);
        }
    }
}

<?php

declare(strict_types=1);

namespace App\Service\Storage;

use Symfony\Component\DependencyInjection\Attribute\Autowire;

final class PrivateDisk implements PrivateObjects
{
    public function __construct(
        #[Autowire('%kernel.project_dir%/var/private/media-objects')] private readonly string $root
    ) {}

    private function path(string $key): string
    {
        if (!preg_match('/\A[a-f0-9]{32}-[a-f0-9]{32}-(original|preview|thumbnail)\z/', $key)) {
            throw new \RuntimeException('Invalid private object key.');
        }
        $path = $this->root.'/'.$key;
        clearstatcache(true, $path);
        if (is_link($this->root) || is_link($path) || (file_exists($path) && !is_file($path))) {
            throw new \RuntimeException('Unsafe private object location.');
        }
        return $path;
    }

    public function put(string $key, string $bytes): void
    {
        $path = $this->path($key);
        if (!is_dir($this->root) && !@mkdir($this->root, 0700, true) && !is_dir($this->root)) {
            throw new \RuntimeException('Unavailable private storage.');
        }
        if ((fileperms($this->root) & 0077) !== 0) {
            throw new \RuntimeException('Private directory permissions required.');
        }
        $digest = hash('sha256', $bytes);
        if (!file_exists($path)) {
            $tmp = $this->root.'/.stage-'.bin2hex(random_bytes(16));
            $handle = fopen($tmp, 'xb');
            if (!$handle) throw new \RuntimeException('Cannot stage private object.');
            try {
                if (!chmod($tmp, 0600) || fwrite($handle, $bytes) !== strlen($bytes) || !fflush($handle)
                    || !fsync($handle) || (!@link($tmp, $path) && !file_exists($path))) {
                    throw new \RuntimeException('Private object write failed.');
                }
            } finally {
                fclose($handle);
                unlink($tmp);
            }
        }
        $this->read($key, $digest);
    }

    public function read(string $key, string $checksum): string
    {
        $bytes = @file_get_contents($this->path($key));
        if ($bytes === false || !hash_equals($checksum, hash('sha256', $bytes))) {
            throw new \RuntimeException('Missing or corrupt private object.');
        }
        return $bytes;
    }

    public function remove(string $key, string $checksum): void
    {
        $path = $this->path($key);
        if (!file_exists($path)) return;
        $this->read($key, $checksum);
        if (!unlink($path)) throw new \RuntimeException('Private object removal failed.');
    }
}

<?php

namespace App\Service\PropertyPhotos;

use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

// One bounded, private upload slot per administrator. Previews never use disk slots.
final class ImportBatches
{
    private const TTL = 1800;

    public function __construct(private readonly string $root = __DIR__.'/../../../var/photo-imports') {}

    private function expire(): void
    {
        foreach (glob($this->root.'/*.part') as $path) {
            if (!preg_match('/^(\d+)\.[a-f0-9]{64}\.[1-7]\.part$/D', basename($path), $match)
                || @filemtime($path) >= time()-self::TTL) continue;
            $lock = @fopen($this->root.'/'.$match[1].'.lock', 'c');
            if (!$lock) continue;
            try {
                if (!flock($lock, LOCK_EX | LOCK_NB)) continue;
                clearstatcache(true, $path);
                if (is_file($path) && filemtime($path) < time()-self::TTL) unlink($path);
            } finally {
                fclose($lock);
            }
        }
    }

    public function receive(int $actor, string $scope, array $request, int $number, int $total, string $path, callable $consume): array
    {
        $root = $this->root;
        if (!is_dir($root) && !@mkdir($root, 0700, true) && !is_dir($root)) {
            throw new \RuntimeException('Cannot prepare photo import.');
        }
        if ($number === 1) $this->expire();
        $slot = $root.'/'.$actor;
        $lock = fopen($slot.'.lock', 'c');
        if (!$lock || !flock($lock, LOCK_EX)) throw new \RuntimeException('Cannot lock photo import.');
        $clear = static function () use ($slot) {
            foreach (glob($slot.'.*.part') as $file) unlink($file);
        };
        try {
            $digests = $request['digests'] ?? null;
            if (!is_array($digests) || !array_is_list($digests) || count($digests) !== $total
                || $digests[$number-1] !== $request['digest']
                || ($request['action'] === 'import') !== ($number === $total)) {
                throw new BadRequestHttpException('Check the complete ZIP and preview again.');
            }
            $token = $number === 1 ? bin2hex(random_bytes(24)) : ($request['session'] ?? null);
            if (!is_string($token) || !preg_match('/^[a-f0-9]{48}$/D', $token)) {
                throw new BadRequestHttpException('Invalid import session.');
            }
            $prefix = $slot.'.'.hash('sha256', json_encode([$scope, $token, $digests], JSON_THROW_ON_ERROR)).'.';
            if ($number === 1) $clear();
            $paths = [];
            for ($i = 1; $i < $number; ++$i) {
                $old = $prefix.$i.'.part';
                if (!is_file($old) || filemtime($old) < time()-self::TTL || ($number === $total && hash_file('sha256', $old) !== $digests[$i-1])) {
                    throw new BadRequestHttpException('Upload expired or changed. Please import the ZIP again.');
                }
                $paths[] = $old;
            }
            if ($number < $total) {
                $dest = $prefix.$number.'.part';
                if (!copy($path, $dest)) throw new \RuntimeException('Cannot stage this upload.');
                chmod($dest, 0600);
                return ['session'=>$token];
            }
            try {
                return $consume([...$paths, $path]);
            } finally {
                $clear();
            }
        } finally {
            fclose($lock);
        }
    }
}

<?php

declare(strict_types=1);

namespace App\Service\PropertyPhotos;

use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use ZipArchive;

/** Private, installation-bound archives. Never extract client-supplied paths. */
final class BackupArchive
{
    private const LIMIT = 1024 * 1024 * 1024;
    private const MANIFEST = 'hausin-v1.bin';
    private readonly string $key;

    public function __construct(#[Autowire('%kernel.secret%')] string $secret, private ImportBatches $uploads)
    {
        if ($secret === '') throw new \LogicException('Missing backup key.');
        $this->key = hash_hkdf('sha256', $secret, 32, 'HausIn property backup v1');
    }

    private function seal(string $bytes): string
    {
        $nonce = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
        return $nonce.sodium_crypto_secretbox($bytes, $nonce, $this->key);
    }

    private function open(ZipArchive $zip, string $entry, int $max): string
    {
        $stat = $zip->statName($entry);
        if (!$stat || $stat['size'] < 40 || $stat['size'] > $max + 40 || $stat['comp_method'] !== ZipArchive::CM_STORE
            || $stat['encryption_method'] !== 0 || ($raw = $zip->getFromName($entry)) === false
            || ($plain = sodium_crypto_secretbox_open(substr($raw, 24), substr($raw, 0, 24), $this->key)) === false) {
            throw new BadRequestHttpException('Invalid or damaged backup, or a different dashboard key.');
        }
        return $plain;
    }

    public function download(array $snapshot, callable $original)
    {
        $file = tmpfile();
        $path = stream_get_meta_data($file)['uri'];
        $zip = new ZipArchive();
        $dir = sys_get_temp_dir().'/hausin-'.bin2hex(random_bytes(16));
        if (!mkdir($dir, 0700)) throw new \RuntimeException('Backup storage unavailable.');
        try {
            if ($zip->open($path, ZipArchive::OVERWRITE) !== true) throw new \RuntimeException('Cannot create backup.');
            $json = json_encode($snapshot, JSON_THROW_ON_ERROR);
            if (strlen($json) > 16777216) throw new BadRequestHttpException('Backup metadata exceeds 16 MiB.');
            $zip->addFromString(self::MANIFEST, $this->seal($json));
            $zip->setCompressionName(self::MANIFEST, ZipArchive::CM_STORE);
            $size = strlen($json);
            foreach ($snapshot['photos'] as $i=>$photo) {
                $bytes = $original($photo['id']);
                if (!$bytes || hash('sha256', $bytes) !== $photo['checksum'] || strlen($bytes) > PhotoVariants::MAX_BYTES) {
                    throw new BadRequestHttpException('An original photo is missing or damaged. No backup created.');
                }
                $size += strlen($bytes);
                if ($size > self::LIMIT) throw new BadRequestHttpException('Backup exceeds 1 GiB.');
                $name = "photos/$i.bin";
                $sealed = $this->seal($bytes);
                if (file_put_contents("$dir/$i", $sealed) !== strlen($sealed) || !$zip->addFile("$dir/$i", $name)
                    || !$zip->setCompressionName($name, ZipArchive::CM_STORE)) throw new \RuntimeException('Cannot store backup photo.');
                unset($bytes, $sealed);
            }
            if (!$zip->close()) throw new \RuntimeException('Cannot finish backup.');
            clearstatcache(true, $path);
            if (filesize($path) > self::LIMIT) throw new BadRequestHttpException('Backup exceeds 1 GiB.');
            // libzip atomically replaces the initial file.
            $result = fopen($path, 'rb');
            fclose($file);
            return $result;
        } finally {
            unset($zip);
            foreach (glob($dir.'/*') as $part) unlink($part);
            rmdir($dir);
        }
    }

    public function inspect(string $path, callable $review): array
    {
        $zip = new ZipArchive();
        if ($zip->open($path, ZipArchive::RDONLY | ZipArchive::CHECKCONS) !== true) {
            throw new BadRequestHttpException('Choose an intact Full Backup ZIP.');
        }
        try {
            $data = json_decode($this->open($zip, self::MANIFEST, 16777216), true, 96, JSON_THROW_ON_ERROR);
            if (!isset($data['photos']) || $zip->numFiles !== count($data['photos'])+1) {
                throw new BadRequestHttpException('Expected a complete Full Backup ZIP.');
            }
            $read = function (int $index) use ($zip, $data) {
                $bytes = $this->open($zip, "photos/$index.bin", PhotoVariants::MAX_BYTES);
                if (hash('sha256', $bytes) !== $data['photos'][$index]['checksum']) throw new BadRequestHttpException('Backup photo mismatch.');
                return $bytes;
            };
            foreach ($data['photos'] as $i=>$_) $read($i);
            return $review($data, $read, hash_file('sha256', $path));
        } finally {
            $zip->close();
        }
    }

    public function ticket(array $state): string
    {
        return hash_hmac('sha256', json_encode($state, JSON_THROW_ON_ERROR), $this->key);
    }

    public function receive($stream, int $actor, string $scope, callable $process): array
    {
        $h = json_decode(fgets($stream, 8192) ?: '', true, 5);
        $n = $h['number'] ?? null;
        $total = $h['total'] ?? null;
        if (!is_int($total) || $total < 1 || $total > 8 || !is_int($n) || $n < 1 || $n > $total
            || !in_array($h['mode'] ?? null, ['preview','restore'], true)) throw new BadRequestHttpException('Invalid backup request.');
        $part = tmpfile();
        $bytes = stream_copy_to_stream($stream, $part, 134217729);
        if (!$bytes || $bytes > 134217728) throw new BadRequestHttpException('Invalid upload size.');
        fflush($part);
        $path = stream_get_meta_data($part)['uri'];
        if ($total === 1) return $process($path, $h);
        $h['digest'] = hash_file('sha256', $path);
        $h['action'] = $n === $total ? 'import' : 'stage';
        return $this->uploads->receive($actor, 'backup/'.$scope.'/'.$h['mode'], $h, $n, $total, $path,
            function ($paths) use ($process, $h) {
                $file = tmpfile();
                foreach ($paths as $path) {
                    $in = fopen($path, 'rb');
                    if (stream_copy_to_stream($in, $file) !== filesize($path)) throw new BadRequestHttpException('Incomplete upload.');
                    fclose($in);
                }
                fflush($file);
                return $process(stream_get_meta_data($file)['uri'], $h);
            });
    }
}

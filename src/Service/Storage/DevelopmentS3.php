<?php

declare(strict_types=1);

namespace App\Service\Storage;

use Aws\Exception\AwsException;
use Aws\Credentials\Credentials;
use Symfony\Component\DependencyInjection\Attribute\Exclude;

/** Development-only opt-in. Never resolve default application or instance credentials. */
#[Exclude]
final class DevelopmentS3 implements PrivateObjects
{
    use ScopedS3;

    private const ROLE = 'HausInPropertyMedia-development';
    private const PREFIX = 'development/media/';

    public static function connect(Credentials $temporary): self
    {
        return self::verifiedClient($temporary);
    }

    public function checkIsolation(string $probe): void
    {
        $args = $this->request($probe);
        $args['Key'] = 'production/media/'.$probe;
        try {
            $this->client->headObject($args);
        } catch (AwsException $e) {
            if ($e->getStatusCode() === 403) return;
            throw $e;
        }
        throw new \RuntimeException('Unexpected cross-prefix access.');
    }
}

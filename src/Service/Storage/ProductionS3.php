<?php

declare(strict_types=1);

namespace App\Service\Storage;

use Aws\Credentials\{Credentials, InstanceProfileProvider};
use Symfony\Component\DependencyInjection\Attribute\Exclude;

#[Exclude]
final class ProductionS3 implements PrivateObjects
{
    use ScopedS3;

    private const SOURCE = 'owners2-ec2-s3-role';
    private const SESSION = 'hausin-property-media';
    private const ROLE = 'HausInPropertyMedia-production';
    private const PREFIX = 'production/media/';

    public static function open(ProductionStorage $storage): self
    {
        $storage->requireEnabled();
        $provider = new InstanceProfileProvider([
            InstanceProfileProvider::CFG_EC2_METADATA_V1_DISABLED => true,
            InstanceProfileProvider::CFG_EC2_METADATA_SERVICE_ENDPOINT => InstanceProfileProvider::DEFAULT_METADATA_SERVICE_IPv4_ENDPOINT,
            'retries'=>1,
        ]);
        return self::fromInstance($provider()->wait());
    }

    /** The instance session can call STS only here. Never pass it to the object client. */
    private static function fromInstance(Credentials $source, ?callable $handler = null): self
    {
        $sts = self::regionalSts(self::clientOptions($source, $handler));
        $base = 'arn:aws:sts::'.self::ACCOUNT.':assumed-role/';
        $prefix = $base.self::SOURCE.'/';
        $caller = $sts->getCallerIdentity()->get('Arn');
        if (!is_string($caller) || !str_starts_with($caller, $prefix)
            || !preg_match('/\Ai-(?:[a-f0-9]{8}|[a-f0-9]{17})\z/', substr($caller, strlen($prefix)))) {
            throw new \LogicException('Expected the production EC2 instance role.');
        }

        $session = $sts->assumeRole([
            'RoleArn'=>'arn:aws:iam::'.self::ACCOUNT.':role/'.self::ROLE,
            'RoleSessionName'=>self::SESSION,
            'DurationSeconds'=>3600,
        ]);
        $expected = $base.self::ROLE.'/'.self::SESSION;
        if (($session['AssumedRoleUser']['Arn'] ?? null) !== $expected) {
            throw new \LogicException('Unexpected production media session.');
        }
        return self::verifiedClient($sts->createCredentials($session), $handler, $expected);
    }
}

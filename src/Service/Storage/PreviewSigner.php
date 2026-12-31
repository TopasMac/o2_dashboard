<?php

declare(strict_types=1);

namespace App\Service\Storage;

use Aws\Credentials\Credentials;
use Aws\S3\S3Client;
use Aws\Sts\StsClient;
use Symfony\Component\DependencyInjection\Attribute\Exclude;

#[Exclude]
final class PreviewSigner
{
    private const ROLE = 'arn:aws:sts::147997122630:assumed-role/HausInPropertyMedia-preview/';
    private const HOST = 'hausin-property-media.s3.us-east-2.amazonaws.com';

    private function __construct(private readonly S3Client $client) {}

    public static function open(string $file): self
    {
        if (!is_file($file) || is_link($file) || (fileperms($file) & 0077) !== 0
            || fileowner($file) !== posix_geteuid()) throw new \LogicException('Private preview session required.');
        $session = json_decode(file_get_contents($file), true, 8, JSON_THROW_ON_ERROR);
        $c = $session['Credentials'];
        return self::connect(new Credentials($c['AccessKeyId'], $c['SecretAccessKey'], $c['SessionToken'],
            strtotime($c['Expiration']) ?: 0));
    }

    private static function connect(Credentials $credentials, ?callable $handler = null): self
    {
        if (!$credentials->getSecurityToken() || $credentials->getExpiration() < time()+90) {
            throw new \LogicException('Temporary credentials required.');
        }
        $options = ['region'=>'us-east-2','version'=>'latest','credentials'=>$credentials,
            'ignore_configured_endpoint_urls'=>true,'use_aws_shared_config_files'=>false, 'retries'=>0];
        if ($handler) $options['handler'] = $handler;
        $sts = new StsClient($options + ['endpoint'=>'https://sts.us-east-2.amazonaws.com']);
        $arn = $sts->getCallerIdentity()->get('Arn');
        if (!is_string($arn) || !str_starts_with($arn, self::ROLE)
            || !preg_match('/\A[\w+=,.@-]{2,64}\z/', substr($arn, strlen(self::ROLE)))) {
            throw new \LogicException('Expected preview role.');
        }
        return new self(new S3Client($options + ['endpoint'=>'https://s3.us-east-2.amazonaws.com']));
    }

    public function url(string $key): string
    {
        if (!preg_match('/\A[a-f0-9]{32}-[a-f0-9]{32}-(thumbnail|preview)\z/', $key)) {
            throw new \InvalidArgumentException('Invalid preview key.');
        }
        $command = $this->client->getCommand('GetObject', [
            'Bucket'=>'hausin-property-media','Key'=>'production/media/'.$key,
            'ResponseCacheControl'=>'private, no-store',
        ]);
        $uri = $this->client->createPresignedRequest($command, '+60 seconds')->getUri();
        if ($uri->getScheme() !== 'https' || $uri->getHost() !== self::HOST
            || $uri->getPath() !== '/production/media/'.$key) throw new \LogicException('Unexpected preview target.');
        return (string)$uri;
    }
}

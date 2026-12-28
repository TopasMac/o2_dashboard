<?php

declare(strict_types=1);

namespace App\Service\Storage;

use Aws\Exception\AwsException;
use Aws\S3\S3Client;
use Aws\Sts\StsClient;
use Aws\Credentials\Credentials;
/** Shared object checks. Role and prefix are fixed by each final adapter. */
trait ScopedS3
{
    private const ACCOUNT = '147997122630';
    private const REGION = 'us-east-2';
    private const BUCKET = 'hausin-property-media';

    private function __construct(private readonly S3Client $client) {}

    private static function clientOptions(Credentials $temporary, ?callable $handler): array
    {
        if (!$temporary->getSecurityToken() || !$temporary->getExpiration() || $temporary->isExpired()) {
            throw new \LogicException('Temporary role credentials required.');
        }
        $options = ['credentials'=>$temporary,'region'=>self::REGION,'version'=>'latest',
            'ignore_configured_endpoint_urls'=>true,'use_aws_shared_config_files'=>false];
        if ($handler !== null) $options['handler'] = $handler;
        return $options;
    }

    private static function regionalSts(array $options): StsClient
    {
        return new StsClient($options + ['endpoint'=>'https://sts.us-east-2.amazonaws.com']);
    }

    private static function verifiedClient(Credentials $temporary, ?callable $handler = null, ?string $expected = null): self
    {
        $options = self::clientOptions($temporary, $handler);
        $arn = self::regionalSts($options)->getCallerIdentity()->get('Arn');
        self::checkIdentity($arn);
        if ($expected !== null && $arn !== $expected) {
            throw new \LogicException('Unexpected AWS session.');
        }
        return new self(new S3Client($options + ['endpoint'=>'https://s3.us-east-2.amazonaws.com']));
    }

    public static function checkIdentity(string $arn): void
    {
        $prefix = 'arn:aws:sts::'.self::ACCOUNT.':assumed-role/'.self::ROLE.'/';
        if (!str_starts_with($arn, $prefix) || !preg_match('/\A[\w+=,.@-]{2,64}\z/', substr($arn, strlen($prefix)))) {
            throw new \LogicException('Unexpected AWS role. No storage operation allowed.');
        }
    }

    private function request(string $key): array
    {
        if (!preg_match('/\A[a-f0-9]{32}-[a-f0-9]{32}-(original|preview|thumbnail)\z/', $key)) {
            throw new \InvalidArgumentException('Invalid media key.');
        }
        return ['Bucket'=>self::BUCKET,'ExpectedBucketOwner'=>self::ACCOUNT,'Key'=>self::PREFIX.$key];
    }

    public function put(string $key, string $bytes): void
    {
        try {
            $this->client->putObject($this->request($key) + ['Body'=>$bytes,'IfNoneMatch'=>'*',
                'ChecksumSHA256'=>base64_encode(hash('sha256', $bytes, true)),
                'ContentType'=>(new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes),'ServerSideEncryption'=>'AES256']);
        } catch (AwsException $e) {
            if ($e->getStatusCode() !== 412) throw $e;
        }
        $this->read($key, hash('sha256', $bytes));
    }

    private function verified(string $key, string $checksum): array
    {
        $object = $this->client->getObject($this->request($key));
        $bytes = (string)$object['Body'];
        if (!hash_equals($checksum, hash('sha256', $bytes)) || $object['ServerSideEncryption'] !== 'AES256'
            || !$object['ETag'] || !$object['VersionId'] || $object['VersionId'] === 'null') {
            throw new \RuntimeException('Object integrity, encryption or version check failed.');
        }
        return [$bytes,$object['ETag']];
    }

    public function read(string $key, string $checksum): string
    {
        return $this->verified($key, $checksum)[0];
    }

    public function remove(string $key, string $checksum): void
    {
        try {
            [, $etag] = $this->verified($key, $checksum);
        } catch (AwsException $e) {
            // A crash after DeleteObject can leave a job pointing at a delete marker.
            // A restricted role may receive 403 for a missing key. Never infer absence from it.
            if ($e->getStatusCode() === 404 && ($e->getAwsErrorCode() === 'NoSuchKey'
                || $e->getResponse()?->getHeaderLine('x-amz-delete-marker') === 'true')) return;
            throw $e;
        }
        $result = $this->client->deleteObject($this->request($key) + ['IfMatch'=>$etag]);
        if (!$result['DeleteMarker']) throw new \RuntimeException('Missing versioned delete marker.');
    }

}

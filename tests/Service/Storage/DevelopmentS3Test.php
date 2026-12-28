<?php

namespace App\Tests\Service\Storage;

use App\Service\Storage\DevelopmentS3;
use Aws\MockHandler;
use Aws\Result;
use Aws\S3\S3Client;
use PHPUnit\Framework\TestCase;

final class DevelopmentS3Test extends TestCase
{
    public function testExactRole(): void
    {
        $base = 'arn:aws:sts::147997122630:assumed-role/HausInPropertyMedia-';
        DevelopmentS3::checkIdentity($base.'development/test');
        foreach ([$base.'production/test',$base.'development/extra/test',str_replace('147997122630','000000000000',$base).'development/test'] as $bad) {
            try {
                DevelopmentS3::checkIdentity($bad);
                self::fail('Wrong identity accepted');
            } catch (\LogicException $e) {
                self::assertStringContainsString('Unexpected AWS role', $e->getMessage());
            }
        }
    }

    public function testRemovalRetryRequiresPositiveEvidenceOfAbsence(): void
    {
        $mock = new MockHandler();
        $client = new S3Client(['region'=>'us-east-2','version'=>'latest','credentials'=>false,'handler'=>$mock]);
        $ref = new \ReflectionClass(DevelopmentS3::class);
        $disk = $ref->newInstanceWithoutConstructor();
        $ref->getProperty('client')->setValue($disk,$client);
        $key = str_repeat('a',32).'-'.str_repeat('b',32).'-thumbnail';
        foreach ([[404,'NoSuchKey',true],[403,'AccessDenied',false],[404,'NoSuchBucket',false]] as [$status,$code,$absent]) {
            $mock->append(new \Aws\Exception\AwsException('fixture',$client->getCommand('GetObject'),[
                'code'=>$code,'response'=>new \GuzzleHttp\Psr7\Response($status),
            ]));
            try {
                $disk->remove($key,hash('sha256','fixture'));
                self::assertTrue($absent);
            } catch (\Aws\Exception\AwsException) {
                self::assertFalse($absent);
            }
        }
    }

    public function testScopedRequestsWithNoNetwork(): void
    {
        $mock = new MockHandler();
        $client = new S3Client(['region'=>'us-east-2','version'=>'latest','credentials'=>false,'handler'=>$mock]);
        $ref = new \ReflectionClass(DevelopmentS3::class);
        $disk = $ref->newInstanceWithoutConstructor();
        $ref->getProperty('client')->setValue($disk, $client);
        $key = str_repeat('f',32).'-'.str_repeat('1',32).'-preview';
        $result = new Result(['Body'=>'fixture','ETag'=>'etag','VersionId'=>'version','ServerSideEncryption'=>'AES256']);
        $mock->append(new Result(), $result, $result, new Result(['DeleteMarker'=>true]));
        $disk->put($key, 'fixture');
        $cmd = $mock->getLastCommand();
        self::assertSame('development/media/'.$key, $cmd['Key']);
        self::assertSame('147997122630', $cmd['ExpectedBucketOwner']);
        self::assertSame('hausin-property-media', $cmd['Bucket']);
        $disk->remove($key,hash('sha256','fixture'));
        self::assertSame('etag', $mock->getLastCommand()['IfMatch']);
        self::assertSame('development/media/'.$key, $mock->getLastCommand()['Key']);
        $this->expectException(\InvalidArgumentException::class);
        $disk->put('../production/'.$key,'fixture');
    }
}

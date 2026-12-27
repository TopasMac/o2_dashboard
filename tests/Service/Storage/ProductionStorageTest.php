<?php

namespace App\Tests\Service\Storage;

use App\Service\Storage\{ProductionS3,ProductionStorage};
use Aws\{MockHandler,Result};
use Aws\S3\S3Client;
use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;

final class ProductionStorageTest extends TestCase
{
    public function testDisabledBeforeAnyConnection(): void
    {
        $db = $this->createMock(Connection::class);
        $db->expects(self::never())->method('fetchOne');
        foreach ([['dev','1'],['test','1'],['prod','0'],['prod','true']] as [$env,$flag]) {
            $storage = new ProductionStorage($db,$env,$flag,'example');
            try {
                $storage->photos();
                self::fail('Disabled access');
            } catch (\LogicException $e) {
                self::assertStringContainsString('disabled',$e->getMessage());
            }
        }
    }

    public function testNoPilotFallback(): void
    {
        $this->expectException(\LogicException::class);
        new \App\Service\Storage\PrivateFiles(':memory:', environment: 'prod');
    }

    public function testRejectDevelopmentDatabaseBeforeGettingCredentials(): void
    {
        $db = $this->createMock(Connection::class);
        $db->expects(self::never())->method('fetchOne');
        $this->expectException(\LogicException::class);
        (new ProductionStorage($db,'prod','1','owners2_dev'))->photos();
    }

    public function testProductionIsolation(): void
    {
        $base = 'arn:aws:sts::147997122630:assumed-role/HausInPropertyMedia-';
        ProductionS3::checkIdentity($base.'production/i-1234567890abcdef0');
        foreach ([$base.'development/test',$base.'production/extra/test',str_replace('147997122630','000000000000',$base).'production/test'] as $bad) {
            try {
                ProductionS3::checkIdentity($bad);
                self::fail('Accepted wrong identity');
            } catch (\LogicException) {}
        }
        $mock = new MockHandler();
        $ref = new \ReflectionClass(ProductionS3::class);
        $disk = $ref->newInstanceWithoutConstructor();
        $ref->getProperty('client')->setValue($disk,new S3Client(['region'=>'us-east-2','version'=>'latest','credentials'=>false,'handler'=>$mock]));
        $key = str_repeat('a',32).'-'.str_repeat('b',32).'-original';
        $result = new Result(['Body'=>'fixture','ETag'=>'etag','VersionId'=>'v1','ServerSideEncryption'=>'AES256']);
        $mock->append(new Result(),$result,$result,new Result(['DeleteMarker'=>true]));
        $disk->put($key,'fixture');
        self::assertSame('production/media/'.$key,$mock->getLastCommand()['Key']);
        $disk->remove($key,hash('sha256','fixture'));
        self::assertSame('production/media/'.$key,$mock->getLastCommand()['Key']);
        self::assertSame('147997122630',$mock->getLastCommand()['ExpectedBucketOwner']);
        $this->expectException(\InvalidArgumentException::class);
        $disk->read('development/media/'.$key,'');
    }
}

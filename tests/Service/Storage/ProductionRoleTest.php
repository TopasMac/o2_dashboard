<?php

declare(strict_types=1);

namespace App\Tests\Service\Storage;

use App\Service\Storage\ProductionS3;
use Aws\{MockHandler, Result};
use Aws\Credentials\Credentials;
use PHPUnit\Framework\TestCase;

final class ProductionRoleTest extends TestCase
{
    private const BASE = 'arn:aws:sts::147997122630:assumed-role/';
    private const SOURCE = self::BASE.'owners2-ec2-s3-role/i-1234567890abcdef0';
    private const SESSION = self::BASE.'HausInPropertyMedia-production/hausin-property-media';

    private function assume(callable $mock, ?Credentials $source = null): ProductionS3
    {
        $method = new \ReflectionMethod(ProductionS3::class, 'fromInstance');
        return $method->invoke(null, $source ?? new Credentials('source','fixture','source-token',time()+600), $mock);
    }

    private function session(string $arn = self::SESSION, int $seconds = 3600): Result
    {
        return new Result(['AssumedRoleUser'=>['Arn'=>$arn], 'Credentials'=>[
            'AccessKeyId'=>'restricted', 'SecretAccessKey'=>'fixture', 'SessionToken'=>'restricted-token',
            'Expiration'=>new \DateTimeImmutable('@'.(time()+$seconds)),
        ]]);
    }

    public function testPoliciesMatchTheFixedRoleChain(): void
    {
        $read = static fn (string $file) => json_decode(file_get_contents(
            dirname(__DIR__, 3).'/docs/operations/property-media-iam/'.$file.'.json'
        ), true, 16, JSON_THROW_ON_ERROR)['Statement'];
        $source = $read('ec2-boundary-inline');
        $trust = $read('production-trust');
        $objects = $read('production-objects');
        $bucket = 'arn:aws:s3:::hausin-property-media';
        $role = 'arn:aws:iam::147997122630:role/';
        self::assertCount(2, $source);
        self::assertSame('Deny', $source[0]['Effect']);
        self::assertSame('s3:*', $source[0]['Action']);
        self::assertSame([$bucket, $bucket.'/*'], $source[0]['Resource']);
        self::assertArrayNotHasKey('Condition', $source[0]);
        self::assertCount(1, $trust);
        self::assertSame(['AWS'=>$role.'owners2-ec2-s3-role'], $trust[0]['Principal']);
        self::assertSame($role.'HausInPropertyMedia-production', $source[1]['Resource']);
        foreach ([$source[1], $trust[0]] as $statement) {
            self::assertSame('Allow', $statement['Effect']);
            self::assertSame('sts:AssumeRole', $statement['Action']);
            self::assertSame([
                'StringEquals'=>['sts:RoleSessionName'=>'hausin-property-media'],
                'NumericEquals'=>['ec2:RoleDelivery'=>'2.0'],
            ], $statement['Condition']);
        }
        self::assertCount(1, $objects);
        self::assertSame('Allow', $objects[0]['Effect']);
        self::assertSame(['s3:GetObject','s3:PutObject','s3:DeleteObject'], $objects[0]['Action']);
        self::assertSame($bucket.'/production/media/*', $objects[0]['Resource']);
    }

    public function testRejectsStaticOrExpiredSourceBeforeSts(): void
    {
        foreach ([new Credentials('source','fixture'), new Credentials('source','fixture','token',time()-60)] as $source) {
            $mock = new MockHandler();
            try {
                $this->assume($mock, $source);
                self::fail('Invalid source accepted');
            } catch (\LogicException $e) {
                self::assertSame('Temporary role credentials required.', $e->getMessage());
            }
        }
    }

    public function testSignsOnlyWithVerifiedRestrictedSession(): void
    {
        $calls = [];
        $mock = new MockHandler([
            new Result(['Arn'=>self::SOURCE]), $this->session(), new Result(['Arn'=>self::SESSION]),
            new Result(['Body'=>'fixture','ETag'=>'etag','VersionId'=>'v1','ServerSideEncryption'=>'AES256']),
        ]);
        $handler = static function ($cmd, $req) use ($mock, &$calls) {
            $calls[] = [$cmd->getName(), $req->getHeaderLine('X-Amz-Security-Token'), $req->getUri()->getHost()];
            if ($cmd->getName() === 'AssumeRole') {
                self::assertSame('arn:aws:iam::147997122630:role/HausInPropertyMedia-production',$cmd['RoleArn']);
                self::assertSame('hausin-property-media',$cmd['RoleSessionName']);
                self::assertSame(3600,$cmd['DurationSeconds']);
            }
            return $mock($cmd,$req);
        };
        $disk = $this->assume($handler);
        $key = str_repeat('a',32).'-'.str_repeat('b',32).'-original';
        self::assertSame('fixture',$disk->read($key,hash('sha256','fixture')));
        self::assertSame('production/media/'.$key,$mock->getLastCommand()['Key']);
        self::assertSame([
            ['GetCallerIdentity','source-token','sts.us-east-2.amazonaws.com'],
            ['AssumeRole','source-token','sts.us-east-2.amazonaws.com'],
            ['GetCallerIdentity','restricted-token','sts.us-east-2.amazonaws.com'],
            ['GetObject','restricted-token','hausin-property-media.s3.us-east-2.amazonaws.com'],
        ],$calls);
    }

    public function testRejectsWrongOrExpiredCredentialsAndNeverFallsBack(): void
    {
        $source = new Result(['Arn'=>self::SOURCE]);
        foreach ([
            [new Result(['Arn'=>self::SESSION])],
            [new Result(['Arn'=>str_replace('147997122630','000000000000',self::SOURCE)])],
            [new Result(['Arn'=>self::BASE.'owners2-ec2-s3-role/other'])],
            [$source,$this->session(self::SOURCE)],
            [$source,$this->session(self::SESSION,-60)],
            [$source,$this->session(),new Result(['Arn'=>self::SOURCE])],
            [$source,$this->session(),new Result(['Arn'=>self::SESSION.'-other'])],
        ] as $queue) {
            $mock = new MockHandler($queue);
            try {
                $this->assume($mock);
                self::fail('Invalid identity accepted');
            } catch (\LogicException) {
                self::assertCount(0,$mock);
            }
        }
        $mock = new MockHandler([$source]);
        $mock->appendException(new \RuntimeException('AssumeRole denied'));
        $this->expectException(\RuntimeException::class);
        $this->expectExceptionMessage('AssumeRole denied');
        $this->assume($mock);
    }
}

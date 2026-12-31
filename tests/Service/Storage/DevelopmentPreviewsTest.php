<?php

declare(strict_types=1);

namespace App\Tests\Service\Storage;

use App\Controller\Api\PropertyPhotosController;
use App\Service\PropertyConfiguration\{ConfigurationStore,LocalConfiguration};
use App\Service\Storage\{DevelopmentPreviews,PreviewSigner};
use Aws\{MockHandler,Result};
use Aws\Credentials\Credentials;
use Doctrine\DBAL\Connection;
use Doctrine\ORM\EntityManagerInterface;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\{Request,RequestStack};
use Symfony\Component\HttpKernel\Event\ControllerEvent;
use Symfony\Component\HttpKernel\Exception\{AccessDeniedHttpException,NotFoundHttpException,ServiceUnavailableHttpException};
use Symfony\Component\HttpKernel\HttpKernelInterface;

final class DevelopmentPreviewsTest extends TestCase
{
    private const ID = '0123456789abcdef0123456789abcdef';
    private const KEY = self::ID.'-'.self::ID.'-thumbnail';
    private const ARN = 'arn:aws:sts::147997122630:assumed-role/HausInPropertyMedia-preview/test';

    private function signer(string $arn = self::ARN): PreviewSigner
    {
        $mock = new MockHandler([new Result(['Arn'=>$arn])]);
        return (new \ReflectionMethod(PreviewSigner::class, 'connect'))->invoke(null,
            new Credentials('fixture','secret','temporary',time()+900), $mock);
    }

    public function testSignsOnlyShortLivedDisplayVariantsOffline(): void
    {
        $signer = $this->signer();
        foreach (['thumbnail','preview'] as $variant) {
            $key = self::ID.'-'.self::ID.'-'.$variant;
            $url = $signer->url($key);
            self::assertStringStartsWith('https://hausin-property-media.s3.us-east-2.amazonaws.com/production/media/'.$key.'?', $url);
            parse_str(parse_url($url, PHP_URL_QUERY), $params);
            self::assertSame('60', $params['X-Amz-Expires']);
            self::assertSame('host', $params['X-Amz-SignedHeaders']);
            self::assertSame('private, no-store', $params['response-cache-control']);
        }
        $this->expectException(\InvalidArgumentException::class);
        $signer->url(self::ID.'-'.self::ID.'-original');
    }

    public function testProposedPermissionsOnlyCoverSignedDisplayReads(): void
    {
        $path = dirname(__DIR__, 3).'/docs/operations/property-media-iam/';
        $policy = json_decode(file_get_contents($path.'preview-only.json'), true, 8, JSON_THROW_ON_ERROR);
        self::assertCount(1, $policy['Statement']);
        $grant = $policy['Statement'][0];
        self::assertSame('s3:GetObject', $grant['Action']);
        self::assertSame('REST-QUERY-STRING', $grant['Condition']['StringEquals']['s3:authType']);
        self::assertSame('60000', $grant['Condition']['NumericLessThanEquals']['s3:signatureAge']);
        $prefix = 'arn:aws:s3:::hausin-property-media/production/media/'.str_repeat('?',32).'-'.str_repeat('?',32).'-';
        self::assertSame([$prefix.'thumbnail', $prefix.'preview'], $grant['Resource']);
        self::assertSame(['AllowedOrigins'=>['http://localhost:3000'],'AllowedMethods'=>['GET']],
            json_decode(file_get_contents($path.'preview-cors.json'), true, 8, JSON_THROW_ON_ERROR));
    }

    public function testExpiredCredentialsAreRefusedBeforeAnyRequest(): void
    {
        $this->expectException(\LogicException::class);
        (new \ReflectionMethod(PreviewSigner::class, 'connect'))->invoke(null,
            new Credentials('fixture','secret','temporary',time()-1), new MockHandler([]));
    }

    public function testOtherRoleCannotSign(): void
    {
        $this->expectException(\LogicException::class);
        $this->signer(str_replace('-preview/', '-production/', self::ARN));
    }

    private function service(Request $request, ?string $flag = '1', ?Connection $db = null): DevelopmentPreviews
    {
        $stack = new RequestStack();
        $stack->push($request);
        $db ??= $this->createMock(Connection::class);
        $db->method('getParams')->willReturn(['host'=>'127.0.0.1','port'=>3308,'dbname'=>'owners2_dev']);
        $db->method('fetchOne')->willReturn('owners2_dev');
        return new DevelopmentPreviews($db, new LocalConfiguration($db, new ConfigurationStore($db)),
            $stack, __DIR__.'/nonexistent', $flag);
    }

    public function testProjectionOnlyForOptedInLocalReads(): void
    {
        $request = Request::create('/');
        $request->attributes->set('owner', 7);
        $service = $this->service($request);
        $controller = new PropertyPhotosController($this->createMock(EntityManagerInterface::class), static fn()=>null, static fn()=>null, null, $service);
        $event = new ControllerEvent($this->createMock(HttpKernelInterface::class), [$controller,'workspace'], $request, 1);
        $disabled = $this->service($request, null);
        $disabled->onController($event);
        self::assertNull($disabled->workspace());
        $service->onController($event);
        self::assertNotNull($service->workspace());
        $request->headers->set('X-Forwarded-For', '192.0.2.1, 127.0.0.1');
        $this->expectException(AccessDeniedHttpException::class);
        $service->onController($event);
    }

    public function testTableReadsRetainPreviewGuards(): void
    {
        $controller = new PropertyPhotosController($this->createMock(EntityManagerInterface::class), static fn()=>null, static fn()=>null);
        $kernel = $this->createMock(HttpKernelInterface::class);
        foreach (['tableSummary','condoTableSummary'] as $action) {
            foreach ([
                ['POST', []], ['HEAD', []], ['PATCH', []], ['DELETE', []],
                ['GET', ['REMOTE_ADDR'=>'192.0.2.9']],
                ['GET', ['HTTP_X_FORWARDED_FOR'=>'192.0.2.9, 127.0.0.1']],
            ] as [$method, $server]) {
                $request = Request::create('/', $method, [], [], [], $server);
                $service = $this->service($request);
                try {
                    $service->onController(new ControllerEvent($kernel, [$controller,$action], $request, 1));
                    self::fail("Unexpected preview access for $method $action");
                } catch (AccessDeniedHttpException) {
                    self::assertNull($service->workspace());
                }
            }

            $request = Request::create('/');
            $event = new ControllerEvent($kernel, [$controller,$action], $request, 1);
            $disabled = $this->service($request, null);
            $disabled->onController($event);
            self::assertFalse($request->attributes->has('_local_photo_projection'));

            $db = $this->createMock(Connection::class);
            $db->method('getParams')->willReturn(['host'=>'127.0.0.1','port'=>3308,'dbname'=>'owners2_dev']);
            $db->method('fetchOne')->willReturn('wrong_database');
            $service = new DevelopmentPreviews($db, new LocalConfiguration($db, new ConfigurationStore($db)),
                new RequestStack(), __DIR__.'/nonexistent', '1');
            try {
                $service->onController($event);
                self::fail("Unexpected database allowed for $action");
            } catch (\LogicException $e) {
                self::assertSame('Expected local owners2_dev.', $e->getMessage());
                self::assertFalse($request->attributes->has('_local_photo_projection'));
            }
        }
    }

    public function testRejectsMutationBeforeWorkspace(): void
    {
        $request = Request::create('/', 'PATCH');
        $controller = new PropertyPhotosController($this->createMock(EntityManagerInterface::class), static fn()=>null, static fn()=>null);
        $this->expectException(AccessDeniedHttpException::class);
        $this->service($request)->onController(new ControllerEvent($this->createMock(HttpKernelInterface::class), [$controller,'workspace'], $request, 1));
    }

    public function testOwnerAndKeyAreCheckedBeforeSessionLookup(): void
    {
        $db = $this->createMock(Connection::class);
        $db->expects(self::exactly(2))->method('fetchAssociative')->willReturnCallback(function ($sql, $params) {
            self::assertStringContainsString('a.condo_id=?', $sql);
            self::assertStringContainsString("a.state IN ('ready','archived')", $sql);
            self::assertSame([7,self::ID,'thumbnail'], $params);
            static $i = 0;
            return ['object_key'=>++$i === 1 ? 'unexpected' : self::KEY, 'generation'=>self::ID, 'checksum'=>str_repeat('a',64)];
        });
        $service = $this->service(Request::create('/'), '1', $db);
        foreach (['original','thumbnail'] as $variant) {
            try {
                $service->preview('condo',7,self::ID,$variant);
                self::fail('Invalid key or variant allowed.');
            } catch (NotFoundHttpException) {}
        }
        $this->expectException(ServiceUnavailableHttpException::class);
        $service->preview('condo',7,self::ID,'thumbnail');
    }
}

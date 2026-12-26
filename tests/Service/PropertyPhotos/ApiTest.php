<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Kernel;
use App\Service\Storage\PrivateFiles;
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\Loader\Configurator\ContainerConfigurator;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;

final class PhotoFixtureKernel extends Kernel
{
    public function getCacheDir(): string
    {
        return $this->getProjectDir().'/var/cache/photo-fixture';
    }

    protected function configureRoutes(\Symfony\Component\Routing\Loader\Configurator\RoutingConfigurator $routes): void
    {
        $routes->import($this->getProjectDir().'/src/Controller/Api/PropertyPhotosController.php', 'attribute');
        $routes->import($this->getProjectDir().'/src/Controller/Api/UnitsController.php', 'attribute');
        $routes->add('api_login_check', '/api/login_check')->methods(['POST']);
    }

    protected function configureContainer(ContainerConfigurator $container): void
    {
        parent::configureContainer($container);
        $key = openssl_pkey_new(['private_key_bits'=>2048]);
        openssl_pkey_export($key, $private);
        $container->extension('lexik_jwt_authentication', [
            'secret_key'=>$private, 'public_key'=>openssl_pkey_get_details($key)['key'], 'pass_phrase'=>'',
        ]);
        $container->extension('doctrine', ['dbal'=>['url'=>'sqlite:///:memory:', 'options'=>[1002=>1000]]]);
        $container->services()->set(PrivateFiles::class)->args([':memory:']);
    }
}

final class ApiTest extends TestCase
{
    private PhotoFixtureKernel $kernel;

    private function call(string $path, string $token = '', string $method = 'GET', string $content = '', string $mime = 'application/json'): Response
    {
        $headers = ['CONTENT_TYPE'=>$mime, 'HTTP_ACCEPT'=>'application/json'];
        if ($token) {
            $headers['HTTP_AUTHORIZATION'] = 'Bearer '.$token;
        }
        $request = Request::create($path, $method, [], [], [], $headers, $content);
        $response = $this->kernel->handle($request);
        $this->kernel->terminate($request, $response);

        return $response;
    }

    public function testAdminOnlyPhotoLifecycle(): void
    {
        $this->kernel = new PhotoFixtureKernel('dev', true);
        $this->kernel->boot();
        $db = $this->kernel->getContainer()->get('doctrine')->getConnection();
        self::assertSame('pdo_sqlite', $db->getParams()['driver']);
        self::assertTrue($db->getParams()['memory']);
        $db->executeStatement('CREATE TABLE user (id INTEGER PRIMARY KEY, email TEXT, roles TEXT, password TEXT, name TEXT, plain_password TEXT, is_enabled INTEGER, employee_id INTEGER)');
        $db->executeStatement('CREATE TABLE unit (id INTEGER PRIMARY KEY, unit_name TEXT, condo_id INTEGER, type TEXT, baths INTEGER, beds INTEGER, pax INTEGER, bed_config TEXT)');
        $db->executeStatement('CREATE TABLE condo (id INTEGER PRIMARY KEY, condo_name TEXT)');
        $db->insert('unit', ['id'=>1, 'unit_name'=>'Suite', 'type'=>'1 Bdr','baths'=>1, 'condo_id'=>2]);
        $db->insert('condo', ['id'=>2, 'condo_name'=>'Plaza']);
        $path = '/api/admin/property-photos';
        self::assertSame(401, $this->call($path)->getStatusCode());
        $tokens = [];
        foreach (['ADMIN','EMPLOYEE'] as $role) {
            $email = strtolower($role).'@example.invalid';
            $password = bin2hex(random_bytes(12));
            $db->insert('user', ['email'=>$email, 'roles'=>json_encode(['ROLE_'.$role]), 'is_enabled'=>1,
                'password'=>password_hash($password, PASSWORD_DEFAULT), 'name'=>'Test']);
            $login = $this->call('/api/login_check', '', 'POST', json_encode(compact('email', 'password')));
            self::assertSame(200, $login->getStatusCode());
            $tokens[$role] = json_decode($login->getContent(), true)['token'];
        }
        $admin = $tokens['ADMIN'];
        $staff = $tokens['EMPLOYEE'];
        self::assertSame(403, $this->call($path, $staff)->getStatusCode());
        foreach (['admin-overview', 'access/door_code', 'cards/identity'] as $suffix) {
            $endpoint = '/api/unit-details/1/'.$suffix;
            self::assertSame(401, $this->call($endpoint)->getStatusCode());
            self::assertSame(403, $this->call($endpoint, $staff)->getStatusCode());
        }
        $card = '/api/unit-details/1/cards/services';
        self::assertSame(403, $this->call($card, $staff, 'PATCH', '{"hoa":true}')->getStatusCode());
        self::assertSame(400, $this->call($card, $admin, 'PATCH', '{"status":"Inactive"}')->getStatusCode());
        self::assertSame(400, $this->call($card, $admin, 'PATCH', '{"internet_deadline":32}')->getStatusCode());
        $list = $this->call($path, $admin);
        self::assertSame(200, $list->getStatusCode());
        self::assertSame(2, json_decode($list->getContent(), true)['unit'][0]['condoId']);
        self::assertSame(404, $this->call($path.'/unit/999', $admin)->getStatusCode());
        ob_start();
        imagejpeg(imagecreatetruecolor(300, 200));
        $jpeg = ob_get_clean();
        $album = $path.'/unit/1';
        self::assertSame(403, $this->call($album, $staff, 'POST', $jpeg, 'image/jpeg')->getStatusCode());
        $upload = $this->call($album, $admin, 'POST', $jpeg, 'image/jpeg');
        self::assertSame(200, $upload->getStatusCode());
        $id = json_decode($upload->getContent(), true)['id'];
        $item = $album.'/'.$id;
        foreach (['original','thumbnail','preview'] as $variant) {
            $url = $item.'/'.$variant;
            self::assertSame(403, $this->call($url, $staff)->getStatusCode());
            $image = $this->call($url, $admin);
            self::assertSame(200, $image->getStatusCode());
            self::assertTrue($image->headers->hasCacheControlDirective('no-store'));
            self::assertSame($variant === 'original' ? 'image/jpeg' : 'image/webp', $image->headers->get('Content-Type'));
        }
        self::assertSame(404, $this->call($path.'/condo/2/'.$id.'/original', $admin)->getStatusCode());
        $json = '{"action":"edit","alt":"Bed","caption":"","labels":["HausIn"],"division":"Main Bedroom"}';
        self::assertSame(403, $this->call($item, $staff, 'PATCH', $json)->getStatusCode());
        self::assertSame(204, $this->call($item, $admin, 'PATCH', $json)->getStatusCode());
        $photos = json_decode($this->call($album, $admin)->getContent(), true);
        self::assertSame('Bed', $photos['active'][0]['alt']);
        self::assertSame(400, $this->call($item, $admin, 'PATCH', '{"action":"publish"}')->getStatusCode());
        self::assertSame(415, $this->call($album, $admin, 'POST', '<svg/>', 'image/svg+xml')->getStatusCode());
        self::assertSame(400, $this->call($album, $admin, 'POST', 'not an image', 'image/jpeg')->getStatusCode());
        self::assertSame(200, $this->call($path.'/condo/2', $admin, 'POST', $jpeg, 'image/jpeg')->getStatusCode());
        $workspace = $album.'/workspace';
        self::assertSame(403, $this->call($workspace, $staff)->getStatusCode());
        $view = $this->call($workspace, $admin);
        self::assertSame(200, $view->getStatusCode());
        $state = json_decode($view->getContent(), true);
        self::assertCount(2, $state['active']);
        self::assertSame(2, $state['condoId']);
        $change = json_encode(['action'=>'cover', 'channel'=>'HausIn', 'ids'=>[$id], 'revision'=>$state['revision']]);
        self::assertSame(403, $this->call($workspace, $staff, 'PATCH', $change)->getStatusCode());
        self::assertSame(200, $this->call($workspace, $admin, 'PATCH', $change)->getStatusCode());
        $rooms = $album.'/rooms';
        self::assertSame(403, $this->call($rooms, $staff)->getStatusCode());
        $plan = json_decode($this->call($rooms, $admin)->getContent(), true);
        self::assertSame('Bedroom 1', $plan['rooms'][0]['name']);
        $plan['layout'] = array_map(fn($value) => $value ?? 0, $plan['configuration']['layout']);
        $plan['layout']['outdoor'] = 'none';
        $plan['layout']['cooking'] = 'kitchen';
        $plan['rooms'][] = ['type'=>'kitchen', 'customName'=>'', 'beds'=>[]];
        $plan['layout']['pax'] = 2;
        $plan['rooms'][0]['beds'] = ['king'=>1];
        self::assertSame(403, $this->call($rooms, $staff, 'PUT', json_encode($plan))->getStatusCode());
        $saved = $this->call($rooms, $admin, 'PUT', json_encode($plan));
        self::assertSame(200, $saved->getStatusCode());
        $stored = json_decode($this->call($rooms, $admin)->getContent(), true);
        self::assertArrayNotHasKey('status', $stored['configuration']);
        self::assertSame(2, $stored['configuration']['layout']['pax']);
        self::assertNull($db->fetchOne('SELECT pax FROM unit WHERE id=1'));
        $roomId = $stored['rooms'][0]['id'];
        $change = ['action'=>'bulk','ids'=>[$id],'revision'=>$state['revision'],'roomId'=>$roomId];
        $assigned = $this->call($workspace, $admin, 'PATCH', json_encode($change));
        self::assertSame('Bedroom 1', json_decode($assigned->getContent(), true)['active'][0]['division']);
        $this->kernel->shutdown();
    }
}

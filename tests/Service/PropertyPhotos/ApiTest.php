<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Kernel;
use App\Service\PropertyConfiguration\{ConfigurationStore, LocalConfiguration};
use App\Service\Storage\{DevelopmentPreviews, MysqlWorkspace, PrivateFiles};
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\RequestStack;
use Symfony\Component\HttpKernel\Event\ControllerEvent;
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
        $routes->import($this->getProjectDir().'/src/Controller/Api/CondoDetailsController.php', 'attribute');
        $routes->import($this->getProjectDir().'/src/Controller/Api/UnitsController.php', 'attribute');
        $routes->import($this->getProjectDir().'/src/Controller/Api/CondosController.php', 'attribute');
        $routes->import($this->getProjectDir().'/src/Controller/Api/UnitMediaController.php', 'attribute');
        $routes->import($this->getProjectDir().'/config/routes/api_platform.yaml');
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
        $container->extension('framework', ['secret'=>bin2hex(random_bytes(32))]);
        $container->services()->set(PrivateFiles::class)->args([':memory:']);
    }
}

final class ApiTest extends TestCase
{
    private PhotoFixtureKernel $kernel;

    private function call(string $path, string $token = '', string $method = 'GET', string $content = '', string $mime = 'application/json', ?string $filename = null): Response
    {
        $headers = ['CONTENT_TYPE'=>$mime, 'HTTP_ACCEPT'=>'application/json'];
        if ($filename !== null) {
            $headers['HTTP_X_UPLOAD_FILENAME'] = rawurlencode($filename);
        }
        if ($token) {
            $headers['HTTP_AUTHORIZATION'] = 'Bearer '.$token;
        }
        $request = Request::create($path, $method, [], [], [], $headers, $content);
        $response = $this->kernel->handle($request);
        $this->kernel->terminate($request, $response);
        if ($method === 'PATCH' && preg_match('~/property-photos/condo/[0-9]+$~', $path) && $response->isSuccessful()) {
            self::assertSame('condo', $request->attributes->get('type'), 'Production workspace scope for bulk changes');
        }

        return $response;
    }

    private function bootProperties(): array
    {
        $this->kernel = new PhotoFixtureKernel('dev', true);
        $this->kernel->boot();
        $db = $this->kernel->getContainer()->get('doctrine')->getConnection();
        self::assertSame('pdo_sqlite', $db->getParams()['driver']);
        self::assertTrue($db->getParams()['memory']);
        $db->executeStatement('CREATE TABLE user (id INTEGER PRIMARY KEY, email TEXT, roles TEXT, password TEXT, name TEXT, plain_password TEXT, is_enabled INTEGER, employee_id INTEGER)');
        $db->executeStatement('CREATE TABLE unit (id INTEGER PRIMARY KEY, unit_name TEXT, condo_id INTEGER, type TEXT, baths INTEGER, beds INTEGER, pax INTEGER, bed_config TEXT, unit_number TEXT, unit_floor TEXT, status TEXT, date_ended TEXT,
            city TEXT, client_id INTEGER, date_started TEXT, payment_type TEXT, cleaning_fee REAL, linens_fee REAL,
            access_type TEXT, access_code TEXT, common_area_code TEXT, wifi_name TEXT, wifi_password TEXT, parking TEXT, hoa INTEGER, hoa_amount REAL,
            cfe INTEGER, cfe_name TEXT, cfe_reference TEXT, cfe_period TEXT, cfe_payment_day INTEGER, cfe_starting_month INTEGER,
            internet INTEGER, internet_isp TEXT, internet_reference TEXT, internet_cost REAL, internet_deadline INTEGER, internet_pago TEXT,
            water INTEGER, water_reference TEXT, water_deadline INTEGER)');
        $db->executeStatement('CREATE TABLE airbnb_listing_draft(scope_key TEXT PRIMARY KEY, revision INT, payload TEXT)');
        $db->executeStatement('CREATE TABLE unit_listing_guide (unit_id INTEGER PRIMARY KEY, checks_json TEXT)');
        $db->executeStatement('CREATE TABLE client (id INTEGER PRIMARY KEY, name TEXT)');
        $db->executeStatement('CREATE TABLE condo (id INTEGER PRIMARY KEY, condo_name TEXT, city TEXT, notes TEXT, door_code TEXT, google_maps TEXT, hoa_bank TEXT, hoa_account_name TEXT, hoa_account_nr TEXT, hoa_due_day INTEGER, hoa_email TEXT)');
        $db->executeStatement('CREATE TABLE condo_contact (id INTEGER PRIMARY KEY, condo_name_id INTEGER, department TEXT, name TEXT, email TEXT, phone TEXT, notes TEXT, position INTEGER)');
        // Exercise the real serializer with a complete mapped unit in the in-memory fixture.
        $em = $this->kernel->getContainer()->get('doctrine')->getManager();
        foreach (['unit'=>\App\Entity\Unit::class, 'client'=>\App\Entity\Client::class] as $table=>$class) {
            $existing = array_column($db->fetchAllAssociative('PRAGMA table_info('.$table.')'), 'name');
            foreach (array_diff($em->getClassMetadata($class)->getColumnNames(), $existing) as $column) {
                $db->executeStatement('ALTER TABLE '.$table.' ADD COLUMN '.$db->quoteIdentifier($column).' TEXT');
            }
        }
        $db->insert('unit', ['id'=>1, 'private_ical_enabled'=>1, 'airbnb_pass'=>'hidden', 'ical_export_token'=>'hidden',
            'airbnb_ical'=>'hidden', 'access_code'=>'hidden', 'wifi_password'=>'hidden', 'hoa_amount'=>15, 'cleaning_fee'=>50, 'unit_name'=>'Suite','status'=>'Active', 'type'=>'1 Bdr','baths'=>1, 'condo_id'=>2]);
        $db->insert('condo', ['id'=>2, 'condo_name'=>'Plaza', 'google_maps'=>'https://maps.app.goo.gl/example']);
        $path = '/api/admin/property-photos';
        self::assertSame(401, $this->call($path)->getStatusCode());
        $tokens = [];
        foreach (['ADMIN','EMPLOYEE','MANAGER','CLIENT'] as $role) {
            $email = strtolower($role).'@example.invalid';
            $password = bin2hex(random_bytes(12));
            $db->insert('user', ['email'=>$email, 'roles'=>json_encode(['ROLE_'.$role]), 'is_enabled'=>1,
                'password'=>password_hash($password, PASSWORD_DEFAULT), 'name'=>'Test']);
            $login = $this->call('/api/login_check', '', 'POST', json_encode(compact('email', 'password')));
            self::assertSame(200, $login->getStatusCode());
            $tokens[$role] = json_decode($login->getContent(), true)['token'];
        }
        return [$db, $em, $path, $tokens];
    }

    public function testAdminOnlyFullPropertyBackups(): void
    {
        [$db,,$base,$tokens] = $this->bootProperties();
        try {
            foreach (['unit/1','condo/2'] as $owner) {
                $path = "$base/$owner";
                foreach (['backup','restore'] as $action) {
                    self::assertSame(401, $this->call("$path/$action", '', 'POST', '{}')->getStatusCode());
                    self::assertSame(403, $this->call("$path/$action", $tokens['EMPLOYEE'], 'POST', '{}')->getStatusCode());
                }
                $response = $this->call("$path/backup", $tokens['ADMIN'], 'POST', '{}');
                self::assertSame(200,$response->getStatusCode());
                self::assertTrue($response->headers->hasCacheControlDirective('no-store'));
                ob_start();
                $response->sendContent();
                $zip = ob_get_clean();
                self::assertStringStartsWith('PK', $zip);
                $post = fn ($data) => $this->call("$path/restore", $tokens['ADMIN'], 'POST',
                    json_encode($data + ['number'=>1,'total'=>1])."\n".$zip, 'application/octet-stream');
                $preview = $post(['mode'=>'preview']);
                self::assertSame(200,$preview->getStatusCode());
                $body = json_decode($preview->getContent(),true);
                self::assertArrayHasKey('ticket',$body);
                self::assertSame(409,$post(['mode'=>'restore'])->getStatusCode());
                self::assertSame(200,$post(['mode'=>'restore','ticket'=>$body['ticket'],'expires'=>$body['expires']])->getStatusCode());
                self::assertSame('hidden',$db->fetchOne('SELECT access_code FROM unit WHERE id=1'));
            }
        } finally {
            $this->kernel->shutdown();
        }
    }

    public static function condoWorkspaceRoutes(): iterable
    {
        yield 'Condo Brief' => ['POST', 'snapshot'];
        yield 'Airbnb progress' => ['GET', 'airbnb-progress'];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('condoWorkspaceRoutes')]
    public function testCondoWorkspaceScope(string $method, string $action): void
    {
        // ProductionStorage treats an owner without a type as a unit. The
        // in-memory photo fixture alone cannot detect a mis-scoped workspace.
        $kernel = new PhotoFixtureKernel('dev', true);
        $kernel->boot();
        try {
            $request = Request::create('/api/admin/property-photos/condo/3/'.$action, $method);
            $router = $kernel->getContainer()->get('router');
            $router->getContext()->fromRequest($request);
            $attributes = $router->matchRequest($request);
            self::assertSame('3', $attributes['owner']);
            self::assertSame('condo', $attributes['type'] ?? null);
        } finally {
            $kernel->shutdown();
        }
    }

    public function testListingDraftHttpRoundTrip(): void
    {
        [$db, , $path, $tokens] = $this->bootProperties();
        $admin = $tokens['ADMIN'];
        $unit = "$path/unit/1/listing-drafts";
        $condo = "$path/condo/2/listing-drafts";
        foreach ([$unit, $condo] as $url) {
            self::assertSame(403, $this->call($url, $tokens['EMPLOYEE'])->getStatusCode());
            foreach (['{', '{"scope":"condo-2","revision":0,"value":[]}'] as $invalid) {
                self::assertSame(400, $this->call($url, $admin, 'PATCH', $invalid)->getStatusCode());
            }
            $response = $this->call($url, $admin);
            self::assertSame(200, $response->getStatusCode());
            self::assertSame('{}', $response->getContent());
        }
        foreach ([$unit=>'listing-1', $condo=>'condo-2'] as $url=>$scope) {
            foreach (['{}', '{"title":{"en":"Suite"},"nested":{},"items":[{},[],null,false,0,1.5,"2"]}'] as $rev=>$value) {
                $body = sprintf('{"scope":"%s","revision":%d,"value":%s}', $scope, $rev, $value);
                $save = $this->call($url, $admin, 'PATCH', $body);
                self::assertSame(200, $save->getStatusCode());
                self::assertSame($rev+1, json_decode($save->getContent())->revision);
                self::assertSame(409, $this->call($url, $admin, 'PATCH', $body)->getStatusCode());
                $row = json_decode($this->call($url, $admin)->getContent())->{$scope};
                self::assertSame($rev+1, $row->revision);
                self::assertSame($value, json_encode($row->value));
            }
        }
        $shared = json_decode($this->call($unit, $admin)->getContent())->{'condo-2'};
        self::assertSame(2, $shared->revision);
        self::assertInstanceOf(\stdClass::class, $shared->value->nested);
        $this->kernel->shutdown();
    }

    public function testUnitBriefUsesSavedIdentityWithoutExposingAccessDetails(): void
    {
        [$db, , $path, $tokens] = $this->bootProperties();
        $album = $path.'/unit/1';
        $admin = $tokens['ADMIN'];
        $spoofed = ['unitName'=>'wrong', 'unitNumber'=>'wrong', 'access_code'=>'hidden'];
        foreach (['002B', null] as $number) {
            $db->update('unit', ['unit_name'=>'Test_002B', 'unit_number'=>$number, 'common_area_code'=>$number === null ? null : 'hidden-code'], ['id'=>1]);
            $progress = $this->call($album.'/guide-progress', $admin, 'PATCH', '{"changes":{"field:9":true,"field:8":true}}');
            self::assertSame(200, $progress->getStatusCode());
            self::assertStringNotContainsString('hidden-code', $progress->getContent());
            self::assertSame($number !== null, json_decode($progress->getContent(), true)['hasCommonAreaCode']);
            $view = json_decode($this->call($album.'/workspace', $admin)->getContent(), true);
            $input = json_encode(['format'=>'brief', 'revision'=>$view['revision'], 'facts'=>$spoofed] + $spoofed);
            self::assertSame(403, $this->call($album.'/export', $tokens['EMPLOYEE'], 'POST', $input)->getStatusCode());
            $response = $this->call($album.'/export', $admin, 'POST', $input);
            self::assertSame(200, $response->getStatusCode());
            ob_start();
            $response->sendContent();
            $file = tmpfile();
            fwrite($file, ob_get_clean());
            fflush($file);
            $zip = new \ZipArchive();
            self::assertTrue($zip->open(stream_get_meta_data($file)['uri']));
            $json = $zip->getFromName('brief.json');
            $zip->close();
            fclose($file);
            $manifest = json_decode($json, true, flags: JSON_THROW_ON_ERROR);
            self::assertSame(1, $manifest['unitId']);
            self::assertSame('Test_002B', $manifest['unitName']);
            self::assertArrayHasKey('unitNumber', $manifest);
            self::assertSame($number, $manifest['unitNumber']);
            self::assertSame($number !== null, $manifest['hasCommonAreaCode']);
            self::assertStringNotContainsString('hidden', $json);
            self::assertStringNotContainsString('wrong', $json);
        }
        $this->kernel->shutdown();
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('tableRoutes')]
    public function testPreviewTableSummary(string $type, int $owner): void
    {
        [$db, , $path, $tokens] = $this->bootProperties();
        $admin = $tokens['ADMIN'];
        $url = "$path/$type/table-summary";
        // Seed the isolated gallery before attaching the read-only listener.
        $db->insert('condo_contact', ['condo_name_id'=>2, 'name'=>'Jo', 'department'=>'Administration']);
        $db->insert('airbnb_listing_draft', ['scope_key'=>'checklist:1','revision'=>1,'payload'=>'{"hosts":true}']);
        $db->insert('unit_listing_guide', ['unit_id'=>1,'checks_json'=>'{"field:0":true}']);
        $album = "$path/$type/$owner";
        $query = $type === 'condo' ? '?area=Exterior&revision='.json_decode($this->call($album, $admin)->getContent(), true)['revision'] : '?roomId=other';
        ob_start();
        imagejpeg(imagecreatetruecolor(320, 200));
        $seed = $this->call($album.$query, $admin, 'POST', ob_get_clean(), 'image/jpeg');
        self::assertSame(200, $seed->getStatusCode());
        $thumbnail = json_decode($seed->getContent(), true)['id'];
        $ordinary = $this->call($url, $admin);
        self::assertSame(200, $ordinary->getStatusCode());

        // Run the real preview gate on routed HTTP requests. Only the target check
        // is mocked. The controller reads the same in-memory gallery as above.
        $target = $this->createMock(Connection::class);
        $target->method('getParams')->willReturn(['host'=>'127.0.0.1','port'=>3308,'dbname'=>'owners2_dev']);
        $target->method('fetchOne')->with('SELECT DATABASE()')->willReturn('owners2_dev');
        $stack = new RequestStack();
        $preview = new DevelopmentPreviews($target, new LocalConfiguration($target, new ConfigurationStore($target)),
            $stack, __DIR__.'/nonexistent', '1');
        $workspace = null;
        $this->kernel->getContainer()->get('event_dispatcher')->addListener('kernel.controller',
            static function (ControllerEvent $event) use ($preview, $stack, &$workspace) {
                $stack->push($event->getRequest());
                try {
                    $preview->onController($event);
                    $workspace = $preview->workspace();
                } finally {
                    $stack->pop();
                }
            });
        self::assertSame(401, $this->call($url)->getStatusCode());
        self::assertSame(403, $this->call($url, $tokens['EMPLOYEE'])->getStatusCode());
        self::assertSame(405, $this->call($url, $admin, 'POST')->getStatusCode());
        self::assertSame(403, $this->call('http://example.invalid'.$url, $admin)->getStatusCode());
        $workspace = null;
        $response = $this->call($url, $admin);
        self::assertSame(200, $response->getStatusCode(), $url);
        self::assertInstanceOf(MysqlWorkspace::class, $workspace);
        self::assertJsonStringEqualsJsonString($ordinary->getContent(), $response->getContent());
        $row = json_decode($response->getContent(), true)[$owner];
        self::assertSame($thumbnail, $row['thumbnail']);
        if ($type === 'condo') {
            self::assertSame(1, $row['photoCount']);
            self::assertSame('Jo', $row['contacts'][0]['name']);
            self::assertNotEmpty($row['sections']);
            self::assertSame('initial', $row['units'][0]['updates']);
        } else {
            self::assertTrue($row['setup']['airbnb_ical']);
            self::assertTrue($row['saved']['hosts']);
            self::assertTrue($row['checks']['field:0']);
            self::assertNotEmpty(json_decode($this->call("$path/unit/warnings", $admin)->getContent(), true)[1]['sections']);
        }
        $this->kernel->shutdown();
    }

    public static function tableRoutes(): iterable
    {
        yield 'Units' => ['unit', 1];
        yield 'Condos' => ['condo', 2];
    }

    public function testCondoTableSummary(): void
    {
        [$db, , $path, $tokens] = $this->bootProperties();
        $admin = $tokens['ADMIN'];
        $url = $path.'/condo/table-summary';
        self::assertSame(403, $this->call($url, $tokens['EMPLOYEE'])->getStatusCode());
        $read = function () use ($url, $admin) {
            $response = $this->call($url, $admin);
            self::assertSame(200, $response->getStatusCode());
            self::assertStringNotContainsString('hidden', $response->getContent());
            return json_decode($response->getContent(), true)[2];
        };
        $db->update('unit', ['unit_number'=>'02b'], ['id'=>1]);
        $db->insert('unit', ['id'=>3, 'condo_id'=>2, 'status'=>'Inactive']);
        $db->insert('unit', ['id'=>4, 'condo_id'=>2, 'status'=>'Active', 'date_ended'=>'2024-01-01']);
        $db->insert('condo_contact', ['condo_name_id'=>2,'department'=>'Reception','name'=>'Alex']);
        $db->insert('condo_contact', ['condo_name_id'=>2,'department'=>'Administration','name'=>'Jo']);
        $row = $read();
        self::assertSame(['02b'], array_column($row['units'], 'unitNumber'));
        self::assertSame('Jo', $row['contacts'][0]['name']);
        self::assertNull($row['thumbnail']);
        $db->update('condo_contact', ['position'=>1], ['name'=>'Alex']);
        $details = '/api/admin/condo-details/2';
        $this->call($details, $admin, 'PUT', json_encode(['revision'=>0, 'amenities'=>[
            'pool'=>1,'gym'=>true,'rooftop'=>true,'elevator'=>true,'frontDesk'=>true,'security'=>true,
        ]]));
        $album = $path.'/condo/2';
        $upload = function ($area, $width) use ($album, $admin) {
            $revision = json_decode($this->call($album, $admin)->getContent(), true)['revision'];
            ob_start();
            imagejpeg(imagecreatetruecolor($width, 200));
            $response = $this->call($album.'?area='.$area.'&revision='.$revision, $admin, 'POST', ob_get_clean(), 'image/jpeg');
            self::assertSame(200, $response->getStatusCode());
            return json_decode($response->getContent(), true)['id'];
        };
        $pool = $upload('Pool', 300);
        $outside = $upload('Exterior', 310);
        $row = $read();
        self::assertSame('Alex', $row['contacts'][0]['name']);
        self::assertSame(['Gym','Rooftop'], $row['missingRooms']);
        self::assertSame(2, $row['photoCount']);
        self::assertSame($outside, $row['thumbnail']);
        self::assertSame('initial', $row['units'][0]['updates']);
        $db->insert('unit_listing_guide', ['unit_id'=>1,'checks_json'=>'{"photos:ready":true}']);
        self::assertSame('pending', $read()['units'][0]['updates']);
        $checks = ['photos:ready'=>true];
        foreach ([$pool,$outside] as $id) $checks["photo:$id:0"] = $checks["photo:$id:1"] = true;
        $db->update('unit_listing_guide', ['checks_json'=>json_encode($checks)], ['unit_id'=>1]);
        self::assertSame('current', $read()['units'][0]['updates']);
        foreach (['cover','archive'] as $action) {
            $view = json_decode($this->call($album, $admin)->getContent(), true);
            $revision = $view['revision'];
            self::assertSame($action === 'archive', $view['active'][0]['manualCover']);
            $response = $this->call($album.'/'.$pool, $admin, 'PATCH', json_encode(compact('action','revision')));
            self::assertSame(204, $response->getStatusCode());
            if ($action === 'cover') self::assertSame($pool, $read()['thumbnail']);
        }
        $row = $read();
        self::assertSame($outside, $row['thumbnail']);
        self::assertSame(1, $row['photoCount']);
        self::assertContains('Pool', $row['missingRooms']);
        self::assertSame('pending', $row['units'][0]['updates']);
        $this->kernel->shutdown();
    }

    public function testUnitTableSummary(): void
    {
        [$db, , $path, $tokens] = $this->bootProperties();
        $admin = $tokens['ADMIN'];
        $url = $path.'/unit/table-summary';
        self::assertSame(403, $this->call($url, $tokens['EMPLOYEE'])->getStatusCode());
        $db->update('unit', ['access_type'=>'Lockbox', 'wifi_name'=>'hidden', 'common_area_code'=>'hidden'], ['id'=>1]);
        $db->update('condo', ['city'=>'Example'], ['id'=>2]);
        foreach (['unit'=>1, 'condo'=>2] as $type=>$id) {
            $warning = json_decode($this->call("$path/$type/warnings", $admin)->getContent(), true)[$id];
            self::assertNotContains('Access & Connectivity', $warning['sections']);
            self::assertNotContains('Condo Information', $warning['sections']);
            self::assertSame(0, $warning['areas']);
        }
        $db->insert('airbnb_listing_draft', ['scope_key'=>'checklist:1','revision'=>1,'payload'=>'{"hosts":true,"notes":"hidden"}']);
        $db->insert('airbnb_listing_draft', ['scope_key'=>'cover-1','revision'=>1,'payload'=>'{"layer":"hidden"}']);
        $db->insert('unit_listing_guide', ['unit_id'=>1,'checks_json'=>'{"field:0":true}']);
        $summary = function () use ($url, $admin) {
            $response = $this->call($url, $admin);
            self::assertSame(200, $response->getStatusCode());
            self::assertStringNotContainsString('hidden', $response->getContent());
            return json_decode($response->getContent(), true)[1];
        };
        $row = $summary();
        self::assertNull($row['thumbnail']);
        self::assertTrue($row['branded']);
        self::assertTrue($row['hasCommonAreaCode']);
        self::assertTrue($row['setup']['airbnb_ical']);
        self::assertSame(['hosts'=>true], $row['saved']);
        self::assertSame(['field:0'=>true], $row['checks']);
        ob_start();
        imagejpeg(imagecreatetruecolor(320, 200));
        $album = $path.'/unit/1';
        $id = json_decode($this->call($album.'?roomId=other', $admin, 'POST', ob_get_clean(), 'image/jpeg')->getContent(), true)['id'];
        self::assertSame($id, $summary()['thumbnail']);
        self::assertSame([], $summary()['photoIds']);
        $this->call($album.'/'.$id, $admin, 'PATCH', '{"action":"edit","labels":["Airbnb"],"caption":"Room","alt":"View"}');
        self::assertSame([$id], $summary()['photoIds']);
        self::assertSame($id, $summary()['main']);
        ob_start();
        imagejpeg(imagecreatetruecolor(340, 200));
        $second = json_decode($this->call($album.'?roomId=other', $admin, 'POST', ob_get_clean(), 'image/jpeg')->getContent(), true)['id'];
        $workspace = $album.'/workspace';
        $change = function (array $patch, ?string $expected) use ($workspace, $summary, $admin) {
            $revision = json_decode($this->call($workspace, $admin)->getContent(), true)['revision'];
            $response = $this->call($workspace, $admin, 'PATCH', json_encode($patch + ['revision'=>$revision]));
            self::assertSame(200, $response->getStatusCode());
            self::assertSame($expected, json_decode($response->getContent(), true)['channels']['Internal']['main']);
            self::assertSame($expected, $summary()['thumbnail']);
        };
        $change(['action'=>'airbnbSelection', 'ids'=>[$second, $id]], $second);
        $change(['action'=>'cover', 'channel'=>'Internal', 'ids'=>[$id]], $id);
        self::assertSame($second, $summary()['main']);
        $change(['action'=>'archive', 'ids'=>[$id]], $second);
        $change(['action'=>'archive', 'ids'=>[$second]], null);
        $this->kernel->shutdown();
    }

    public function testLegacyTourBeforeFirstGuideOpen(): void
    {
        [$db, , $path, $tokens] = $this->bootProperties();
        $admin = $tokens['ADMIN'];
        $album = $path.'/unit/1';
        $checks = fn () => json_decode($this->call($album.'/guide-progress', $admin)->getContent(), true)['checks'];
        $upload = function ($width) use ($album, $admin) {
            ob_start();
            imagejpeg(imagecreatetruecolor($width, 200));
            $response = $this->call($album.'?roomId=other', $admin, 'POST', ob_get_clean(), 'image/jpeg');
            self::assertSame(200, $response->getStatusCode());
            return json_decode($response->getContent(), true)['id'];
        };
        $select = function ($id, $caption) use ($album, $admin) {
            $input = ['action'=>'edit', 'labels'=>['Airbnb'], 'caption'=>$caption, 'alt'=>'Synthetic view'];
            self::assertSame(204, $this->call($album.'/'.$id, $admin, 'PATCH', json_encode($input))->getStatusCode());
        };
        $first = $upload(300);
        $select($first, 'Original');
        $key = 'photo:'.$first;
        $legacy = [$key.':0'=>true, $key.':1'=>true, $key.':2'=>true];
        $db->insert('unit_listing_guide', ['unit_id'=>1, 'checks_json'=>json_encode($legacy)]);
        $second = $upload(310);
        $select($second, 'New photo');
        self::assertSame(['photos:ready'=>true] + $legacy, $checks());
        self::assertArrayNotHasKey('photo:'.$second.':0', $checks());

        // Identical saved checks with two photos already selected means partial setup.
        $db->update('unit_listing_guide', ['checks_json'=>json_encode($legacy)], ['unit_id'=>1]);
        $select($upload(320), 'Another photo');
        self::assertSame($legacy, $checks());
        $view = json_decode($this->call($album.'/workspace', $admin)->getContent(), true);
        foreach ($view['channels']['Airbnb']['order'] as $id) {
            $legacy["photo:$id:0"] = $legacy["photo:$id:1"] = true;
        }
        $db->insert('airbnb_listing_draft', ['scope_key'=>'cover-1','revision'=>1,'payload'=>'{"layer":"synthetic"}']);
        $db->update('unit_listing_guide', ['checks_json'=>json_encode($legacy)], ['unit_id'=>1]);
        $select($first, 'Revised');
        self::assertArrayNotHasKey('photos:ready', $checks());
        $cover = 'cover:'.$view['channels']['Airbnb']['main'];
        $legacy += [$cover.':0'=>true, $cover.':1'=>true];
        $db->update('unit_listing_guide', ['checks_json'=>json_encode($legacy)], ['unit_id'=>1]);
        $select($first, 'Revised again');
        $after = $checks();
        self::assertTrue($after['photos:ready']);
        self::assertArrayNotHasKey($key.':1', $after);
        self::assertTrue($after[$key.':0']);
        self::assertTrue($after[$key.':2']);
        self::assertTrue($after['photo:'.$second.':1']);
        $this->kernel->shutdown();
    }

    public function testAdminOnlyPhotoLifecycle(): void
    {
        [$db, $em, $path, $tokens] = $this->bootProperties();
        $admin = $tokens['ADMIN'];
        $staff = $tokens['EMPLOYEE'];
        self::assertSame(403, $this->call($path, $staff)->getStatusCode());
        foreach (['admin-overview', 'access/door_code', 'cards/identity'] as $suffix) {
            $endpoint = '/api/unit-details/1/'.$suffix;
            self::assertSame(401, $this->call($endpoint)->getStatusCode());
            self::assertSame(403, $this->call($endpoint, $staff)->getStatusCode());
        }
        foreach ([
            ['/api/unit-details/1/cards/access', 'GET'], ['/api/unit-details/1/cards/access', 'PATCH'],
            ['/api/unit-details/1', 'GET'], ['/api/unit-details/1/overview', 'GET'],
            ['/api/admin/units/1/edit', 'GET'], ['/api/admin/units/1/edit', 'PATCH'], ['/api/admin/units/1/calendar-link', 'GET'],
            ['/api/units', 'POST'], ['/api/units/1', 'PATCH'], ['/api/units/1', 'DELETE'],
            ['/api/condos', 'GET'], ['/api/condos/2', 'GET'], ['/api/condo_contacts', 'GET'],
            ['/api/units/1', 'PUT'], ['/api/condos-list', 'GET'], ['/api/units/1/media', 'GET'],
            ['/api/admin/condo-details/2', 'GET'], [$path.'/unit/1/workspace', 'GET'],
        ] as [$route, $method]) {
            self::assertSame(401, $this->call($route, '', $method)->getStatusCode(), $route);
            foreach (['CLIENT', 'EMPLOYEE', 'MANAGER'] as $role) {
                self::assertSame(403, $this->call($route, $tokens[$role], $method)->getStatusCode(), $role.' '.$route);
            }
        }
        self::assertSame(403, $this->call('/api/unit-list', $tokens['CLIENT'])->getStatusCode());
        self::assertSame(403, $this->call('/api/units/1', $tokens['CLIENT'])->getStatusCode());
        foreach (['EMPLOYEE','MANAGER','ADMIN','EMPLOYEE'] as $role) {
            foreach (['/api/units', '/api/units/1'] as $url) {
                $lookup = $this->call($url, $tokens[$role]);
                self::assertSame(200, $lookup->getStatusCode(), $role.' '.$url);
                self::assertStringNotContainsString('hidden', $lookup->getContent());
                self::assertStringContainsString('cleaningFee', $lookup->getContent());
                self::assertSame($role !== 'EMPLOYEE', str_contains($lookup->getContent(), 'hoaAmount'), $role.' '.$url);
                self::assertTrue($lookup->headers->hasCacheControlDirective('no-store'));
            }
        }
        self::assertSame(409, $this->call('/api/units/1', $admin, 'PATCH',
            '{"bed_config":[],"private_ical_enabled":false,"airbnb_pass":""}')->getStatusCode());
        $prefill = $this->call('/api/admin/units/1/edit', $admin);
        self::assertSame(200, $prefill->getStatusCode());
        $values = json_decode($prefill->getContent(), true);
        self::assertArrayNotHasKey('airbnb_pass', $values);
        self::assertArrayNotHasKey('ical_export_token', $values);
        self::assertSame('hidden', $values['access_code']);
        self::assertFalse($values['configurationManaged']);
        $card = '/api/unit-details/1/cards/services';
        self::assertSame(403, $this->call($card, $staff, 'PATCH', '{"hoa":true}')->getStatusCode());
        self::assertSame(400, $this->call($card, $admin, 'PATCH', '{"status":"Inactive"}')->getStatusCode());
        self::assertSame(400, $this->call($card, $admin, 'PATCH', '{"internet_deadline":32}')->getStatusCode());
        foreach (['unit'=>1,'condo'=>2] as $type=>$owner) {
            $url = $path.'/'.$type.'/warnings';
            self::assertSame(403, $this->call($url, $staff)->getStatusCode());
            $warning = json_decode($this->call($url, $admin)->getContent(), true)[$owner];
            self::assertSame($type === 'unit' ? ['sections','areas','empty','missingRooms','fields'] : ['sections','areas','empty','missingRooms'], array_keys($warning));
            self::assertTrue($warning['empty']);
            if ($type === 'unit') {
                self::assertContains('Property Layout', $warning['sections']);
                self::assertSame(['access_type','wifi_name'], $warning['fields']['Access & Connectivity']);
            } else {
                self::assertNotContains('Amenities', $warning['sections']);
            }
        }
        $list = $this->call($path, $admin);
        self::assertSame(200, $list->getStatusCode());
        self::assertSame(2, json_decode($list->getContent(), true)['unit'][0]['condoId']);
        self::assertSame(404, $this->call($path.'/unit/999', $admin)->getStatusCode());
        ob_start();
        imagejpeg(imagecreatetruecolor(300, 200));
        $jpeg = ob_get_clean();
        $album = $path.'/unit/1';
        self::assertSame(403, $this->call($album, $staff, 'POST', $jpeg, 'image/jpeg')->getStatusCode());
        $upload = $this->call($album, $admin, 'POST', $jpeg, 'image/jpeg', 'Cámara 01 #5.JPG');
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
        $initial = $this->call($item.'/original', $admin);
        self::assertSame('attachment; filename="Suite_Unassigned_01.jpg"', $initial->headers->get('Content-Disposition'));
        self::assertSame($jpeg, $initial->getContent());
        $this->call($album, $admin, 'POST', $jpeg, 'image/jpeg', 'duplicate.jpg');
        $json = '{"action":"edit","alt":"Bed","caption":"","labels":["HausIn"],"division":"Main Bedroom"}';
        self::assertSame(403, $this->call($item, $staff, 'PATCH', $json)->getStatusCode());
        self::assertSame(204, $this->call($item, $admin, 'PATCH', $json)->getStatusCode());
        $photos = json_decode($this->call($album, $admin)->getContent(), true);
        self::assertSame('Cámara 01 #5.JPG', $photos['active'][0]['originalFilename']);
        self::assertSame('Bed', $photos['active'][0]['alt']);
        self::assertSame(400, $this->call($item, $admin, 'PATCH', '{"action":"publish"}')->getStatusCode());
        self::assertSame(415, $this->call($album, $admin, 'POST', '<svg/>', 'image/svg+xml')->getStatusCode());
        self::assertSame(400, $this->call($album, $admin, 'POST', 'not an image', 'image/jpeg')->getStatusCode());
        $initialShared = json_decode($this->call($path.'/condo/2', $admin)->getContent(), true);
        $uploadShared = fn () => $this->call($path.'/condo/2?area=Rooftop%20Pool&revision='.$initialShared['revision'], $admin, 'POST', $jpeg, 'image/jpeg');
        self::assertSame(200, $uploadShared()->getStatusCode());
        self::assertSame(409, $uploadShared()->getStatusCode());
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
        $plan['layout']['bedroom'] = 2;
        $plan['rooms'][] = ['type'=>'bedroom','customName'=>'','beds'=>['single'=>2]];
        $plan['layout']['parking'] = 1;
        $plan['rooms'][0]['beds'] = ['king'=>1];
        self::assertSame(403, $this->call($rooms, $staff, 'PUT', json_encode($plan))->getStatusCode());
        $stale = ['sourceRevision'=>'outdated'] + $plan;
        self::assertSame(409, $this->call($rooms, $admin, 'PUT', json_encode($stale))->getStatusCode());
        $saved = $this->call($rooms, $admin, 'PUT', json_encode($plan));
        self::assertSame(200, $saved->getStatusCode());
        $stored = json_decode($this->call($rooms, $admin)->getContent(), true);
        self::assertArrayNotHasKey('status', $stored['configuration']);
        self::assertSame(2, $stored['configuration']['layout']['pax']);
        self::assertSame(1, $stored['configuration']['layout']['parking']);
        self::assertNull($db->fetchOne('SELECT pax FROM unit WHERE id=1'));
        $em->clear();
        $prefill = json_decode($this->call('/api/admin/units/1/edit', $admin)->getContent(), true);
        self::assertTrue($prefill['configurationManaged']);
        self::assertSame('2 Bdr', $prefill['type']);
        self::assertSame(2, $prefill['pax']);
        self::assertSame(3, $prefill['beds']);
        $lookup = json_decode($this->call('/api/units/1', $staff)->getContent(), true);
        self::assertSame(3, $lookup['beds']);
        self::assertSame(2, $lookup['pax']);
        $filtered = json_decode($this->call('/api/unit-list?type=2%20Bdr', $admin)->getContent(), true);
        self::assertSame(['2 Bdr'], array_column($filtered, 'type'));
        self::assertSame([], json_decode($this->call('/api/unit-list?type=1%20Bdr', $admin)->getContent(), true));
        self::assertSame(['king','single','single'], array_column($prefill['bed_config'], 'type'));
        self::assertSame('1 Bdr', $stored['source']['type']);
        self::assertSame(409, $this->call('/api/admin/units/1/edit', $admin, 'PATCH',
            '{"pax":10,"unit_name":"Stale"}')->getStatusCode());
        self::assertSame(409, $this->call('/api/units/1', $admin, 'PATCH', '{"bed_config":[]}')->getStatusCode());
        self::assertSame('Suite', $db->fetchOne('SELECT unit_name FROM unit WHERE id=1'));
        self::assertSame('1 Bdr', $db->fetchOne('SELECT type FROM unit WHERE id=1'));
        $roomId = $stored['rooms'][0]['id'];
        $change = ['action'=>'bulk','ids'=>[$id],'revision'=>$state['revision'],'roomId'=>$roomId];
        $assigned = $this->call($workspace, $admin, 'PATCH', json_encode($change));
        self::assertSame('Bedroom 1', json_decode($assigned->getContent(), true)['active'][0]['division']);
        ob_start();
        imagejpeg(imagecreatetruecolor(31, 22));
        $second = ob_get_clean();
        $upload = $this->call($album.'?roomId='.$roomId, $admin, 'POST', $second, 'image/jpeg');
        self::assertSame(200, $upload->getStatusCode());
        $newId = json_decode($upload->getContent(), true)['id'];
        $active = json_decode($this->call($workspace, $admin)->getContent(), true)['active'];
        self::assertSame($roomId, array_column($active, 'roomId', 'id')[$newId]);
        $name = fn ($file) => $this->call($album.'/'.$file.'/original', $admin)->headers->get('Content-Disposition');
        self::assertSame('attachment; filename="Suite_Bedroom_1_01.jpg"', $name($id));
        self::assertSame('attachment; filename="Suite_Bedroom_1_02.jpg"', $name($newId));
        $snapshot = json_decode($this->call($workspace, $admin)->getContent(), true);
        $reorder = ['action'=>'tourOrder', 'ids'=>[$newId, $id], 'revision'=>$snapshot['revision']];
        self::assertSame(200, $this->call($workspace, $admin, 'PATCH', json_encode($reorder))->getStatusCode());
        self::assertSame('attachment; filename="Suite_Bedroom_1_02.jpg"', $name($id));
        $db->update('unit', ['unit_name'=>'5aLia_13'], ['id'=>1]);
        self::assertSame('attachment; filename="5aLia_13_Bedroom_1_01.jpg"', $name($newId));
        $shared = $path.'/condo/2';
        $revision = fn () => json_decode($this->call($shared, $admin)->getContent(), true)['revision'];
        self::assertSame('Rooftop Pool', json_decode($this->call($shared, $admin)->getContent(), true)['active'][0]['division']);
        $sharedId = json_decode($this->call($shared, $admin)->getContent(), true)['active'][0]['id'];
        $old = $revision();
        $deleteShared = fn ($rev) => $this->call($shared.'/'.$sharedId, $admin, 'PATCH',
            json_encode(['action'=>'delete', 'revision'=>$rev]));
        self::assertSame(409, $deleteShared(null)->getStatusCode());
        $this->call($shared.'/'.$sharedId, $admin, 'PATCH', json_encode([
            'revision'=>$old,
            'action'=>'edit', 'division'=>'Pool / Área', 'labels'=>[], 'alt'=>'', 'caption'=>'',
        ]));
        self::assertSame(409, $deleteShared($old)->getStatusCode());
        self::assertSame('attachment; filename="Plaza_Pool_Area_01.jpg"',
            $this->call($shared.'/'.$sharedId.'/original', $admin)->headers->get('Content-Disposition'));
        $endpoint = $album.'/import';
        $tmp = tmpfile();
        $zip = new \ZipArchive();
        self::assertTrue($zip->open(stream_get_meta_data($tmp)['uri'], \ZipArchive::OVERWRITE));
        $text = ['caption'=>'Balcony', 'alt'=>'Two chairs', 'captionEs'=>'Balcón', 'altEs'=>'Dos sillas'];
        $photos = [];
        for ($i = 1; $i <= 2; ++$i) {
            $item = $text + ['original'=>"originals/$i.png", 'enhanced'=>"enhanced/$i.png", 'room'=>'Bedroom 2'];
            $photos[] = $item;
            foreach (['original','enhanced'] as $key) {
                ob_start();
                imagepng(imagecreatetruecolor(20 + $i, $key === 'original' ? 12 : 14));
                $images[$i][$key] = ob_get_clean();
                $zip->addFromString($item[$key], $images[$i][$key]);
            }
        }
        $zip->addFromString('metadata.json', json_encode(['version'=>1, 'unit'=>'5aLia_13', 'photos'=>$photos]));
        $zip->close();
        $bytes = file_get_contents(stream_get_meta_data($tmp)['uri']);
        fclose($tmp);
        $send = fn ($token, $payload) => $this->call($endpoint, $token, 'POST',
            json_encode($payload)."\n".$bytes, 'application/octet-stream');
        $preview = ['action'=>'preview'];
        self::assertSame(403, $send($staff, $preview)->getStatusCode());
        $result = $send($admin, $preview);
        self::assertSame(200, $result->getStatusCode(), substr($result->getContent(), 0, 300));
        $review = json_decode($result->getContent(), true);
        self::assertFalse($review['photos'][0]['duplicate']);
        $payload = ['action'=>'import', 'digest'=>$review['digest'], 'selected'=>[$text, $text + ['roomId'=>-9]]];
        self::assertSame(400, $send($admin, $payload)->getStatusCode());
        self::assertFalse(json_decode($send($admin, $preview)->getContent(), true)['photos'][0]['duplicate']);
        $payload['selected'][1]['roomId'] = $roomId;
        $payload['selected'][0]['captionEs'] = 'Terraza';
        self::assertSame(200, $send($admin, $payload)->getStatusCode());
        self::assertTrue(json_decode($send($admin, $preview)->getContent(), true)['photos'][0]['duplicate']);
        self::assertSame(400, $send($admin, $payload)->getStatusCode());
        $imported = array_column(json_decode($this->call($workspace, $admin)->getContent(), true)['active'], null, 'originalFilename');
        self::assertSame('Terraza', $imported['1.png']['captionEs']);
        self::assertSame('Dos sillas', $imported['1.png']['altEs']);
        self::assertNull($imported['1.png']['roomId']);
        self::assertSame($roomId, $imported['2.png']['roomId']);
        self::assertSame([], $imported['1.png']['labels']);
        $master = $album.'/'.$imported['1.png']['id'];
        self::assertSame($images[1]['enhanced'], $this->call($master.'/original', $admin)->getContent());
        self::assertSame(404, $this->call($master.'/enhanced', $admin)->getStatusCode());
        self::assertSame(403, $this->call($master, $staff, 'PATCH', '{"action":"delete"}')->getStatusCode());
        self::assertSame(204, $this->call($master, $admin, 'PATCH', '{"action":"delete"}')->getStatusCode());
        self::assertSame(404, $this->call($master.'/preview', $admin)->getStatusCode());
        $english = array_intersect_key($text, ['caption'=>1, 'alt'=>1]);
        // Version 2 has one final image per entry and a metadata-only source filename.
        $tmp = tmpfile();
        $zip = new \ZipArchive();
        self::assertTrue($zip->open(stream_get_meta_data($tmp)['uri'], \ZipArchive::OVERWRITE));
        $zip->addFromString('enhanced/unit_01.png', $images[1]['enhanced']);
        $zip->addFromString('metadata.json', json_encode(['version'=>2, 'unit'=>'5aLia_13',
            'areas'=>[['name'=>'Bedroom 1','description'=>'Room']], 'photos'=>[
            $english + ['enhanced'=>'enhanced/unit_01.png', 'originalFilename'=>'Cámara.png', 'recommendation'=>['decision'=>'use','order'=>1,'reason'=>'Bedroom view']],
        ]]));
        $zip->close();
        $bytes = file_get_contents(stream_get_meta_data($tmp)['uri']);
        fclose($tmp);
        $sendV2 = fn ($payload) => $this->call($endpoint, $admin, 'POST',
            json_encode($payload)."\n".$bytes, 'application/octet-stream');
        $review = json_decode($sendV2($preview)->getContent(), true);
        self::assertSame('Cámara.png', $review['photos'][0]['filename']);
        self::assertArrayNotHasKey('original', $review['photos'][0]);
        self::assertFalse($review['photos'][0]['duplicate']);
        self::assertArrayNotHasKey('descriptionEs', $review['areas'][0]);
        self::assertSame(200, $sendV2(['action'=>'import', 'digest'=>$review['digest'], 'selected'=>[$english],
            'areas'=>[['key'=>$roomId] + $review['areas'][0]]])->getStatusCode());
        $rooms = json_decode($this->call($workspace, $admin)->getContent(), true)['areas'];
        $active = json_decode($this->call($workspace, $admin)->getContent(), true)['active'];
        self::assertSame('Bedroom view', array_column($active, null, 'originalFilename')['Cámara.png']['recommendation']['reason']);
        self::assertSame('Room', $rooms[0]['description']);
        self::assertTrue(json_decode($sendV2($preview)->getContent(), true)['photos'][0]['duplicate']);
        $active = json_decode($this->call($workspace, $admin)->getContent(), true)['active'];
        $saved = array_column($active, null, 'originalFilename')['Cámara.png'];
        self::assertSame('Balcony', $saved['caption']);
        self::assertSame($images[1]['enhanced'], $this->call($album.'/'.$saved['id'].'/original', $admin)->getContent());
        $area = $album.'/areas';
        $description = ['key'=>$roomId,'description'=>'A quiet bedroom','descriptionEs'=>'Una habitación tranquila'];
        self::assertSame(403, $this->call($area, $staff, 'PUT', json_encode($description))->getStatusCode());
        self::assertSame(400, $this->call($area, $admin, 'PUT', json_encode(['key'=>-1] + $description))->getStatusCode());
        self::assertSame(200, $this->call($area, $admin, 'PUT', json_encode($description))->getStatusCode());
        $common = ['revision'=>$revision(), 'key'=>'Pool / Área','description'=>'Shared pool','descriptionEs'=>'Piscina compartida'];
        self::assertSame(200, $this->call($shared.'/areas', $admin, 'PUT', json_encode($common))->getStatusCode());
        $view = json_decode($this->call($workspace, $admin)->getContent(), true);
        self::assertSame('Shared pool', $view['sharedAreas'][0]['description']);
        $export = fn ($ids) => $this->call($album.'/export', $admin, 'POST', json_encode(['ids'=>$ids,'revision'=>$view['revision']]));
        self::assertSame(400, $export([$id, 'foreign'])->getStatusCode());
        $download = $export([$sharedId, $id]);
        self::assertSame(200, $download->getStatusCode());
        ob_start();
        $download->sendContent();
        $zipBytes = ob_get_clean();
        $tmp = tmpfile();
        fwrite($tmp, $zipBytes);
        fflush($tmp);
        $zip = new \ZipArchive();
        self::assertTrue($zip->open(stream_get_meta_data($tmp)['uri']));
        self::assertSame(3, $zip->numFiles);
        $guide = $zip->getFromName('Descriptions.txt');
        self::assertStringNotContainsString('Una habitación tranquila', $guide);
        self::assertStringContainsString('A quiet bedroom', $guide);
        self::assertStringContainsString('Shared pool', $guide);
        self::assertStringContainsString('Shared', $zip->getNameIndex(0));
        self::assertStringContainsString('Bedroom', $zip->getNameIndex(1));
        self::assertSame($initial->getContent(), $zip->getFromIndex(1));
        $zip->close();
        fclose($tmp);
        $details = '/api/admin/condo-details/2';
        self::assertSame(401, $this->call($details)->getStatusCode());
        self::assertSame(403, $this->call($details.'/map', $staff, 'POST')->getStatusCode());
        self::assertSame(404, $this->call('/api/admin/condo-details/99/map', $admin, 'POST')->getStatusCode());
        $denied = $this->call($details, $staff);
        self::assertSame(403, $denied->getStatusCode(), substr($denied->getContent(), 0, 450));
        self::assertSame(403, $this->call($details, $staff, 'PUT', '{}')->getStatusCode());
        self::assertSame(404, $this->call('/api/admin/condo-details/99', $admin)->getStatusCode());
        $db->insert('condo_contact', ['id'=>1, 'condo_name_id'=>2, 'department'=>'Admin', 'name'=>'Example']);
        $db->insert('unit', ['id'=>3, 'condo_id'=>2, 'unit_name'=>'Former', 'status'=>'Inactive']);
        $db->insert('unit', ['id'=>4, 'condo_id'=>2, 'unit_name'=>'Ended', 'status'=>'Active', 'date_ended'=>'2025-01-01']);
        $db->insert('unit', ['id'=>5, 'condo_id'=>null, 'unit_name'=>'Elsewhere', 'status'=>'Active']);
        $result = $this->call($details, $admin);
        self::assertSame(200, $result->getStatusCode(), substr($result->getContent(), 0, 400));
        $profile = json_decode($result->getContent(), true);
        self::assertSame([1], array_column($profile['units'], 'id'));
        self::assertSame('Admin', $profile['contacts'][0]['department']);
        self::assertSame('https://maps.app.goo.gl/example', $profile['condo']['googleMaps']);
        self::assertSame([], $profile['amenities']);
        self::assertNull($profile['location']);
        self::assertSame(403, $this->call($details.'/map', $staff, 'PUT', '{}')->getStatusCode());
        $savePin = fn ($data) => $this->call($details.'/map', $admin, 'PUT', json_encode($data));
        $readPin = fn () => json_decode($this->call($details, $admin)->getContent(), true)['location'];
        $pin = ['latitude'=>0, 'longitude'=>-87.1234567];
        self::assertSame(200, $savePin($pin)->getStatusCode());
        foreach ([['latitude'=>91], ['longitude'=>-181], ['latitude'=>''], ['longitude'=>null]] as $bad) {
            self::assertSame(400, $savePin($bad + $pin)->getStatusCode());
        }
        self::assertSame($pin, $readPin());
        self::assertSame($pin, json_decode($this->call($workspace, $admin)->getContent(), true)['condoLocation']);
        self::assertSame(200, $savePin(['clear'=>true])->getStatusCode());
        self::assertNull($readPin());
        $saveAmenities = fn ($patch) => $this->call($details, $admin, 'PUT', json_encode(['amenities'=>$patch, 'revision'=>0]));
        foreach ([['pool'=>-1], ['gym'=>1], ['parking'=>'yes'], ['other'=>true]] as $bad) {
            self::assertSame(400, $saveAmenities($bad)->getStatusCode());
        }
        $beforeShared = json_decode($this->call($path.'/unit/warnings', $admin)->getContent(), true)[1];
        $amenities = ['pool'=>2, 'rooftopPool'=>1, 'gym'=>true, 'security'=>false, 'parking'=>'assigned', 'laundryRoom'=>true];
        self::assertSame(200, $saveAmenities($amenities)->getStatusCode());
        self::assertSame(409, $saveAmenities(['pool'=>1])->getStatusCode());
        self::assertSame($amenities, json_decode($this->call($details, $admin)->getContent(), true)['amenities']);
        $saveNotes = fn ($notes) => $this->call($details, $admin, 'PUT', json_encode([
            'revision'=>1, 'amenities'=>$amenities, 'amenityNotes'=>$notes,
        ]));
        self::assertSame(400, $saveNotes(['other'=>'bad'])->getStatusCode());
        self::assertSame(400, $saveNotes(['gym'=>str_repeat('a', 501)])->getStatusCode());
        self::assertSame(200, $saveNotes(['gym'=>' 09:00–17:00 ', 'security'=>'Hidden'])->getStatusCode());
        $updated = json_decode($this->call($details, $admin)->getContent(), true);
        self::assertSame(['gym'=>'09:00–17:00', 'security'=>'Hidden'], $updated['amenityNotes']);
        self::assertSame($amenities, $updated['amenities']);
        $unitView = json_decode($this->call($workspace, $admin)->getContent(), true);
        $condoWarning = json_decode($this->call($path.'/condo/warnings', $admin)->getContent(), true)[2];
        $unitWarning = json_decode($this->call($path.'/unit/warnings', $admin)->getContent(), true)[1];
        self::assertGreaterThan(0, $condoWarning['areas']);
        self::assertSame(count($unitWarning['missingRooms']), $unitWarning['areas']);
        self::assertSame($beforeShared['missingRooms'], $unitWarning['missingRooms']);
        self::assertSame(4, $unitWarning['areas']);
        self::assertTrue($unitView['sharedLaundry']);
        self::assertSame('assigned', $unitView['condoParking']);
        $areas = $unitView['sharedAreas'];
        self::assertTrue(array_column($areas, 'configured', 'key')['Laundry Room']);
        self::assertContains('Gym', array_column($areas, 'key'));
        self::assertContains('Rooftop Pool', array_column($areas, 'key'));
        self::assertNotContains('Security', array_column($areas, 'key'));
        $brief = json_decode($this->call($shared, $admin)->getContent(), true);
        self::assertSame(['Gym'=>'09:00–17:00'], $brief['amenityNotes']);
        self::assertSame(['Pool'=>2, 'Rooftop Pool'=>1, 'Gym'=>true, 'Parking'=>'assigned', 'Laundry Room'=>true], $brief['enabledAmenities']);
        $amenities['parking'] = 'firstCome';
        self::assertSame(200, $this->call($details, $admin, 'PUT', json_encode([
            'revision'=>2, 'amenities'=>$amenities,
        ]))->getStatusCode());
        self::assertSame('firstCome', json_decode($this->call($workspace, $admin)->getContent(), true)['condoParking']);
        $tmp = tmpfile();
        $zip = new \ZipArchive();
        self::assertTrue($zip->open(stream_get_meta_data($tmp)['uri'], \ZipArchive::OVERWRITE));
        $zip->addFromString('enhanced/shared.png', $images[1]['enhanced']);
        $zip->addFromString('metadata.json', json_encode(['version'=>2, 'condo'=>'Plaza', 'condoId'=>2,
            'areas'=>[['name'=>'Gym','description'=>'Shared gym','descriptionEs'=>'Gimnasio compartido']],
            'photos'=>[$english + ['room'=>'Gym', 'enhanced'=>'enhanced/shared.png', 'originalFilename'=>'gym.png',
            'recommendation'=>['decision'=>'use', 'order'=>1, 'reason'=>'Wide view']]]]));
        $zip->close();
        $package = file_get_contents(stream_get_meta_data($tmp)['uri']);
        fclose($tmp);
        $sendShared = fn ($payload) => $this->call($shared.'/import', $admin, 'POST',
            json_encode($payload)."\n".$package, 'application/octet-stream');
        self::assertSame(400, $this->call($endpoint, $admin, 'POST', json_encode($preview)."\n".$package, 'application/octet-stream')->getStatusCode());
        $review = json_decode($sendShared($preview)->getContent(), true);
        self::assertFalse($review['photos'][0]['duplicate']);
        $payload = ['action'=>'import', 'revision'=>$review['revision'], 'digest'=>$review['digest'], 'areas'=>[['key'=>'Gym'] + $review['areas'][0]]];
        self::assertSame(400, $sendShared($payload + ['selected'=>[$text + ['division'=>'Security']]])->getStatusCode());
        self::assertSame(200, $sendShared($payload + ['selected'=>[$text + ['division'=>'Gym']]])->getStatusCode());
        $gallery = json_decode($this->call($shared, $admin)->getContent(), true);
        self::assertSame('Gym', array_column($gallery['active'], 'division', 'originalFilename')['gym.png']);
        self::assertSame('Gimnasio compartido', array_column($gallery['areas'], 'descriptionEs', 'key')['Gym']);
        $gym = array_column($gallery['active'], null, 'originalFilename')['gym.png'];
        self::assertSame('Wide view', $gym['recommendation']['reason']);
        self::assertTrue(json_decode($sendShared($preview)->getContent(), true)['photos'][0]['duplicate']);
        $change = ['revision'=>$gallery['revision'], 'action'=>'edit', 'division'=>'Gym', 'labels'=>[], 'caption'=>'Old'] + $text;
        self::assertSame(204, $this->call($shared.'/'.$gym['id'], $admin, 'PATCH', json_encode($change))->getStatusCode());
        $newReview = json_decode($sendShared($preview)->getContent(), true);
        $candidate = $newReview['photos'][0];
        $payload['revision'] = $newReview['revision'];
        self::assertSame('Old', $candidate['previous']['caption']);
        unset($payload['areas'][0]['descriptionEs']);
        $update = $payload + ['selected'=>[$english + ['update'=>$candidate['update']]]];
        self::assertSame(1, json_decode($sendShared($update)->getContent(), true)['updated']);
        self::assertSame(409, $sendShared($update)->getStatusCode());
        $after = json_decode($this->call($shared, $admin)->getContent(), true)['active'];
        self::assertCount(count($gallery['active']), $after);
        self::assertSame($text['caption'], array_column($after, 'caption', 'id')[$gym['id']]);
        self::assertSame('Balcón', array_column($after, 'captionEs', 'id')[$gym['id']]);
        $updatedAreas = json_decode($this->call($shared, $admin)->getContent(), true)['areas'];
        self::assertSame('Gimnasio compartido', array_column($updatedAreas, 'descriptionEs', 'key')['Gym']);
        $ids = [$sharedId, $gym['id']];
        $bulk = fn ($action, $archived, $area = null, $selection = null) => $this->call($shared, $admin, 'PATCH',
            json_encode(['revision'=>$revision(), 'action'=>$action, 'archived'=>$archived, 'division'=>$area, 'ids'=>$selection ?? $ids]));
        self::assertSame(403, $this->call($shared, $staff, 'PATCH', '{}')->getStatusCode());
        self::assertSame(400, $bulk('move', false, 'Unknown')->getStatusCode());
        self::assertSame(400, $bulk('delete', false, null, [$sharedId, $id])->getStatusCode());
        self::assertSame(400, $bulk('archive', false, null, [$sharedId, $sharedId])->getStatusCode());
        $beforeLink = $revision();
        $db->update('unit', ['condo_id'=>2], ['id'=>5]);
        self::assertSame(409, $deleteShared($beforeLink)->getStatusCode());
        $otherWorkspace = $path.'/unit/5/workspace';
        $other = json_decode($this->call($otherWorkspace, $admin)->getContent(), true);
        $beforeSelection = $revision();
        $selectShared = ['revision'=>$other['revision'], 'ids'=>[$sharedId], 'action'=>'cover', 'channel'=>'Airbnb'];
        self::assertSame(200, $this->call($otherWorkspace, $admin, 'PATCH', json_encode($selectShared))->getStatusCode());
        self::assertSame(409, $deleteShared($beforeSelection)->getStatusCode());
        $impact = json_decode($this->call($shared, $admin)->getContent(), true);
        self::assertSame('Elsewhere', $impact['linkedUnits'][5]);
        self::assertSame('cover', $impact['usage'][$sharedId][5]['Airbnb']);
        $other = json_decode($this->call($otherWorkspace, $admin)->getContent(), true);
        $db->update('unit', ['condo_id'=>null], ['id'=>5]);
        self::assertSame(409, $this->call($otherWorkspace, $admin, 'PATCH', json_encode([
            'action'=>'cover','ids'=>[$sharedId],'channel'=>'Airbnb','revision'=>$other['revision'],
        ]))->getStatusCode());
        self::assertSame([], json_decode($this->call($otherWorkspace, $admin)->getContent(), true)['active']);
        $db->update('unit', ['condo_id'=>2], ['id'=>5]);
        $beforeMove = $revision();
        $moved = json_decode($bulk('move', false, 'Other')->getContent(), true);
        self::assertSame(409, $this->call($shared, $admin, 'PATCH', json_encode([
            'revision'=>$beforeMove, 'action'=>'delete', 'archived'=>false, 'ids'=>$ids,
        ]))->getStatusCode());
        self::assertSame(['Other','Other'], array_column($moved['active'], 'division'));
        self::assertSame($text['caption'], array_column($moved['active'], 'caption', 'id')[$gym['id']]);
        self::assertCount(2, json_decode($bulk('archive', false)->getContent(), true)['archive']);
        self::assertSame(400, $bulk('delete', false)->getStatusCode());
        $tableRow = fn () => json_decode($this->call($path.'/unit/table-summary', $admin)->getContent(), true)[5];
        self::assertSame([], $tableRow()['photoIds']);
        $restored = json_decode($bulk('restore', true, 'Gym')->getContent(), true);
        self::assertSame(['Gym','Gym'], array_column($restored['active'], 'division'));
        $other = json_decode($this->call($otherWorkspace, $admin)->getContent(), true);
        self::assertSame($sharedId, $other['channels']['Airbnb']['main']);
        $table = $tableRow();
        self::assertSame($other['channels']['Airbnb']['order'], $table['photoIds']);
        self::assertSame($sharedId, $table['main']);
        self::assertNull($table['thumbnail'], 'Do not automatically choose a shared amenity.');
        self::assertNull($other['channels']['Internal']['main']);
        $chosen = $this->call($otherWorkspace, $admin, 'PATCH', json_encode([
            'action'=>'cover','ids'=>[$sharedId],'channel'=>'Internal','revision'=>$other['revision'],
        ]));
        self::assertSame(200, $chosen->getStatusCode());
        self::assertSame($sharedId, $tableRow()['thumbnail']);
        self::assertSame(2, $tableRow()['thumbnailCondoId']);
        $db->update('unit', ['condo_id'=>null], ['id'=>5]);
        self::assertNull($tableRow()['thumbnail']);
        $db->update('unit', ['condo_id'=>2], ['id'=>5]);
        $beforeDelete = $revision();
        self::assertSame([], json_decode($bulk('delete', false)->getContent(), true)['active']);
        $other = json_decode($this->call($otherWorkspace, $admin)->getContent(), true);
        self::assertNull($other['channels']['Airbnb']['main']);
        self::assertSame(409, $deleteShared($beforeDelete)->getStatusCode());

        $reviewedZip = function (array $metadata, array $header) use ($shared, $admin, $images) {
            $tmp = tmpfile();
            $zip = new \ZipArchive();
            $zip->open(stream_get_meta_data($tmp)['uri'], \ZipArchive::OVERWRITE);
            if ($metadata['photos']) {
                if (isset($metadata['photos'][0]['replaces'])) {
                    ob_start();
                    imagepng(imagecreatetruecolor(49,42));
                    $zip->addFromString('enhanced/test.png', ob_get_clean());
                } else {
                    $zip->addFromString('enhanced/test.png', $images[2]['enhanced']);
                }
            }
            $zip->addFromString('metadata.json', json_encode($metadata));
            // Rebuilt preview and import fixtures must have identical ZIP timestamps for digest validation.
            for ($i = 0; $i < $zip->numFiles; ++$i) {
                $zip->setMtimeIndex($i, 1700000000);
            }
            $zip->close();
            return $this->call($shared.'/import', $admin, 'POST', json_encode($header)."\n".
                file_get_contents(stream_get_meta_data($tmp)['uri']), 'application/octet-stream');
        };
        $meta = ['version'=>2, 'condo'=>'Plaza', 'condoId'=>2, 'approvedCondo'=>true,
            'neighborhoodOutput'=>'Near the park.', 'photos'=>[]];
        self::assertSame('Near the park.', json_decode($reviewedZip($meta, $preview)->getContent(), true)['neighborhoodOutput']);
        self::assertSame(400, $reviewedZip(['condoId'=>3] + $meta, $preview)->getStatusCode());
        self::assertSame('Near the park', json_decode($reviewedZip(['otherThingsToNote'=>'Near the park'] + $meta, $preview)->getContent(), true)['otherThingsToNote']);
        self::assertSame(400, $reviewedZip(['otherThingsToNote'=>[]] + $meta, $preview)->getStatusCode());
        self::assertSame('Pool', json_decode($reviewedZip(['guestAccess'=>'Pool'] + $meta, $preview)->getContent(), true)['guestAccess']);
        self::assertSame(400, $reviewedZip(['guestAccess'=>[]] + $meta, $preview)->getStatusCode());
        self::assertSame(400, $reviewedZip(['neighborhoodOutput'=>[]] + $meta, $preview)->getStatusCode());
        $meta['photos'][] = $text + ['room'=>'Exterior','enhanced'=>'enhanced/test.png','originalFilename'=>'extra.png',
            'recommendation'=>['decision'=>'archive','order'=>1,'reason'=>'Similar angle']];
        $checked = json_decode($reviewedZip($meta, $preview)->getContent(), true);
        self::assertTrue($checked['approvedCondo']);
        $result = $reviewedZip($meta, ['action'=>'import','revision'=>$checked['revision'],'digest'=>$checked['digest'],
            'selected'=>[$text + ['division'=>'Exterior','archive'=>true]]]);
        self::assertSame(200, $result->getStatusCode(), $result->getContent());
        $final = json_decode($this->call($shared, $admin)->getContent(), true);
        self::assertSame([], $final['active']);
        self::assertArrayNotHasKey('Exterior', $final['enabledAmenities']);
        self::assertSame('extra.png', $final['archive'][0]['originalFilename']);
        $download = fn ($format, $token) => $this->call($shared.'/snapshot', $token, 'POST',
            json_encode(['format'=>$format,'neighborhoodOutput'=>'<script>alert(1)</script>', 'guestAccess'=>'<b>Gym:</b> Gym & pool', 'otherThingsToNote'=>'Near the park', 'aboutHausIn'=>'Hosted by HausIn', 'doorCode'=>'private']));
        self::assertSame(403, $download('brief', $staff)->getStatusCode());
        $snapshot = function () use ($download, $admin) {
            $response = $download('brief', $admin);
            self::assertSame(200, $response->getStatusCode());
            ob_start();
            $response->sendContent();
            $tmp = tmpfile();
            fwrite($tmp, ob_get_clean());
            $zip = new \ZipArchive();
            self::assertTrue($zip->open(stream_get_meta_data($tmp)['uri']));
            $html = $zip->getFromName('photo-guide.html');
            self::assertStringContainsString('<strong>Gym:</strong> Gym &amp; pool', $html);
            self::assertStringContainsString('data:image/', $html);
            self::assertStringNotContainsString('<script>', $html);
            $raw = $zip->getFromName('condo.json');
            self::assertStringContainsString('Near the park', $html);
            self::assertStringContainsString('Hosted by HausIn', $html);
            self::assertSame('Near the park', json_decode($raw, true)['otherThingsToNote']);
            self::assertSame('<b>Gym:</b> Gym & pool', json_decode($raw, true)['guestAccess']);
            self::assertStringNotContainsString('doorCode', $raw);
            self::assertStringNotContainsString('linkedUnits', $raw);
            $data = json_decode($raw, true);
            $row = $data['photos'][0];
            $bytes = $zip->getFromName($row['file']);
            self::assertSame($row['sha256'], hash('sha256', $bytes));
            $zip->close();
            return [$data, $bytes];
        };
        $originals = function ($format) use ($download, $admin) {
            $response = $download($format, $admin);
            self::assertSame(200, $response->getStatusCode());
            ob_start();
            $response->sendContent();
            $tmp = tmpfile();
            fwrite($tmp, ob_get_clean());
            $zip = new \ZipArchive();
            self::assertTrue($zip->open(stream_get_meta_data($tmp)['uri']));
            self::assertSame(1, $zip->numFiles);
            return [$zip->getNameIndex(0), $zip->getFromIndex(0)];
        };
        self::assertSame(400, $download('selected', $admin)->getStatusCode());
        [$entry, $original] = $originals('all');
        self::assertStringStartsWith('Archived/', $entry);
        self::assertSame($images[2]['enhanced'], $original);
        [$brief] = $snapshot();
        self::assertStringStartsWith('archived/thumbnails/', $brief['photos'][0]['file']);
        $guide = $download('guide', $admin)->getContent();
        self::assertStringContainsString('data:image/', $guide);
        self::assertStringNotContainsString('<script>', $guide);
        self::assertArrayNotHasKey('captionEs', $brief['photos'][0]);
        self::assertArrayNotHasKey('altEs', $brief['photos'][0]);
        self::assertStringNotContainsString('Dos sillas', $guide);
        $existingId = $brief['photos'][0]['id'];
        $change = ['id'=>$existingId, 'room'=>'Gym','caption'=>'New view',
            'recommendation'=>['decision'=>'use','order'=>1,'reason'=>'Reviewed']];
        $delta = ['baseRevision'=>$brief['revision'],'changes'=>[$change],'photos'=>[]] + $meta;
        self::assertSame(400, $reviewedZip(['changes'=>[['id'=>str_repeat('f',32)] + $change]] + $delta, $preview)->getStatusCode());
        $apply = function ($delta) use ($reviewedZip, $preview) {
            $result = json_decode($reviewedZip($delta, $preview)->getContent(), true);
            $header = ['action'=>'import','revision'=>$result['revision'],'digest'=>$result['digest'],'selected'=>[]];
            self::assertSame(400, $reviewedZip($delta, $header)->getStatusCode());
            self::assertSame(200, $reviewedZip($delta, $header + ['applyChanges'=>true])->getStatusCode());
            self::assertSame(409, $reviewedZip($delta, $preview)->getStatusCode());
        };
        $apply($delta);
        [$brief, $bytes] = $snapshot();
        [$entry, $original] = $originals('selected');
        self::assertStringStartsWith('Gym/', $entry);
        self::assertSame($bytes, $original);
        self::assertSame($images[2]['enhanced'], $bytes);
        self::assertSame('New view', $brief['photos'][0]['caption']);
        self::assertSame($existingId, $brief['photos'][0]['id']);
        $delta['baseRevision'] = $brief['revision'];
        $delta['changes'][0]['room'] = 'Other';
        $apply($delta);
        [$brief] = $snapshot();
        self::assertSame('Other', $brief['photos'][0]['room']);
        $delta['baseRevision'] = $brief['revision'];
        $delta['changes'][0]['recommendation']['decision'] = 'archive';
        $apply($delta);
        [$brief] = $snapshot();
        self::assertTrue($brief['photos'][0]['archived']);
        $progress = fn ($unit, $changes) => $this->call($path.'/unit/'.$unit.'/guide-progress', $admin,
            'PATCH', json_encode(['changes'=>$changes]));
        $status = fn () => json_decode($this->call($shared.'/airbnb-progress', $admin)->getContent(), true);
        $photos = fn ($unit) => json_decode($this->call($path.'/unit/'.$unit.'/workspace', $admin)->getContent(), true)['channels']['Airbnb'];
        $key = 'photo:'.$existingId;
        self::assertSame(403, $this->call($shared.'/airbnb-progress', $staff)->getStatusCode());
        self::assertSame(200, $bulk('restore', true, 'Other', [$existingId])->getStatusCode());
        foreach ([1,5] as $unit) {
            self::assertContains($existingId, $photos($unit)['order']);
            self::assertSame(200, $progress($unit, [$key.':0'=>true,$key.':1'=>true,'review:cover'=>false,'review:first'=>false])->getStatusCode());
        }
        // Simulate a fully checked legacy tour before a condo change, without opening the new guide.
        $legacy = [];
        foreach ($photos(5)['order'] as $legacyId) {
            $legacy['photo:'.$legacyId.':0'] = $legacy['photo:'.$legacyId.':1'] = true;
        }
        $db->update('unit_listing_guide', ['checks_json'=>json_encode($legacy)], ['unit_id'=>5]);
        $checksFor = fn ($id) => json_decode($this->call($path.'/unit/'.$id.'/guide-progress', $admin)->getContent(), true)['checks'];
        $complete = $status();
        self::assertSame(200, $bulk('archive', false, null, [$existingId])->getStatusCode());
        foreach ([1,5] as $unit) {
            self::assertNotContains($existingId, $photos($unit)['order']);
            self::assertGreaterThan($complete[$unit]['pending'], $status()[$unit]['pending']);
        }
        $before = $status();
        $progress(5, [$key.':0'=>false,$key.':1'=>false]);
        self::assertSame($before[1], $status()[1]);
        self::assertSame($before[5]['pending']-1, $status()[5]['pending']);
        self::assertSame(200, $bulk('restore', true, 'Other', [$existingId])->getStatusCode());
        foreach ([1,5] as $unit) {
            self::assertContains($existingId, $photos($unit)['order']);
            $progress($unit, ['review:cover'=>false,'review:first'=>false]);
        }
        self::assertTrue($checksFor(5)['photos:ready'] ?? false, 'Legacy completion must survive a gallery change before the first guide open');
        self::assertSame($complete[1], $status()[1]);
        self::assertSame($complete[5]['pending']+1, $status()[5]['pending']);
        $delta['baseRevision'] = $revision();
        $delta['photos'] = [['replaces'=>$existingId,'room'=>'Exterior','enhanced'=>'enhanced/test.png','originalFilename'=>'new.png',
            'recommendation'=>['decision'=>'use','order'=>1,'reason'=>'New angle']] + $text];
        $result = json_decode($reviewedZip($delta, $preview)->getContent(), true);
        self::assertSame('new.png', $result['changes'][0]['replacement']);
        $header = ['action'=>'import','revision'=>$result['revision'],'digest'=>$result['digest'],
            'selected'=>[$text + ['division'=>'Exterior']],'applyChanges'=>true];
        self::assertArrayNotHasKey('Exterior', json_decode($this->call($shared, $admin)->getContent(), true)['enabledAmenities']);
        $response = $reviewedZip($delta, $header);
        self::assertSame(200, $response->getStatusCode(), $response->getContent());
        $profile = json_decode($response->getContent(), true)['amenityProfile'];
        self::assertTrue($profile['amenities']['exterior']);
        self::assertSame('firstCome', $profile['amenities']['parking']);
        self::assertSame(['gym'=>'09:00–17:00','security'=>'Hidden'], $profile['amenityNotes']);
        $afterImport = json_decode($this->call($shared, $admin)->getContent(), true);
        self::assertTrue($afterImport['enabledAmenities']['Exterior']);
        self::assertSame('Exterior', $afterImport['active'][0]['division']);
        $new = $photos(5)['main'];
        self::assertNotNull($new);
        self::assertNotSame($existingId, $new);
        self::assertContains($new, $photos(1)['order']);
        self::assertSame('Cover', $status()[5]['review']);
        $this->kernel->shutdown();
    }
}

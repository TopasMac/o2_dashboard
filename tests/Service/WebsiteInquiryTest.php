<?php
namespace App\Tests\Service;

use App\Communications\{WebsiteInquiries, InquiryMail};
use App\Service\{NotificationClock, NotificationStore};
use App\Tests\Support\NotificationDatabase;
use Doctrine\DBAL\{Connection, DriverManager};
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;

final class WebsiteInquiryTest extends TestCase
{
    private Connection $db;
    private WebsiteInquiries $store;
    private const INPUT = ['id'=>'12345678-1234-4123-8123-123456789abc','kind'=>'message','language'=>'en',
        'name'=>'Ana <b>','email'=>'ana@example.test','comments'=>'private <script>','phone'=>''];

    protected function setUp(): void
    {
        $this->db = DriverManager::getConnection(['driver'=>'pdo_sqlite','memory'=>true]);
        require_once dirname(__DIR__,2).'/migrations/Version20261227000200.php';
        $migration = new \DoctrineMigrations\Version20261227000200($this->db,new \Psr\Log\NullLogger());
        $migration->up(new \Doctrine\DBAL\Schema\Schema());
        foreach ($migration->getSql() as $sql) {
            $this->db->executeStatement($sql->getStatement());
        }
        $this->store = new WebsiteInquiries($this->db,'test');
    }

    private function notificationDatabase(): Connection
    {
        $db = NotificationDatabase::create();
        $migration = new \DoctrineMigrations\Version20261227000200($db, new \Psr\Log\NullLogger());
        $migration->up(new \Doctrine\DBAL\Schema\Schema());
        foreach ($migration->getSql() as $sql) $db->executeStatement($sql->getStatement());
        return $db;
    }

    public function testProductionActivationOnlyCoversNewSubmissions(): void
    {
        $db = $this->notificationDatabase();
        $store = new NotificationStore($db, new NotificationClock());
        $off = new WebsiteInquiries($db,'prod','public',$store,2);
        $on = new WebsiteInquiries($db,'prod','public',$store,2,'1');
        self::assertSame(201,$off->save(self::INPUT,'ip'));
        self::assertSame(200,$on->save(self::INPUT,'ip'));
        self::assertSame(409,$on->save(['name'=>'Changed'] + self::INPUT,'ip'));
        self::assertSame(0,$db->fetchOne('SELECT COUNT(*) FROM notification'));
        foreach ([
            'proposal'=>['location'=>'Tulum','bedrooms'=>'studio'],
            'broker'=>['location'=>'both','interest'=>'terms','phone'=>'15555550123'],
            'message'=>[],
        ] as $kind=>$fields) {
            $data = ['id'=>substr(self::INPUT['id'],0,-1).$db->fetchOne('SELECT COUNT(*) FROM website_inquiry'),
                'kind'=>$kind,'language'=>'es'] + $fields + self::INPUT;
            self::assertSame(201,$on->save($data,'ip'));
            self::assertSame(200,$on->save($data,'ip'));
            $id = $db->fetchOne('SELECT id FROM notification WHERE external_id=?',[$data['id']]);
            self::assertSame($kind,$store->inquiryDetails(2,$id,'prod')['kind']);
            self::assertNull($store->inquiryDetails(1,$id,'prod'));
        }
        self::assertSame(3,$store->inbox(2,'active',1,25)['high_count']);
        self::assertSame(8,$db->fetchOne('SELECT COUNT(*) FROM website_mail'));
        self::assertSame(201,$off->save(['id'=>substr(self::INPUT['id'],0,-1).'8'] + self::INPUT,'ip'));
        self::assertSame(3,$db->fetchOne('SELECT COUNT(*) FROM notification'));
    }

    public function testBadRecipientAndNotificationWriteFailurePreserveSubmissionAndBothJobs(): void
    {
        foreach ([0, '2invalid', 99, 3, 4, 2, 1] as $recipient) {
            $db = $this->notificationDatabase();
            $db->executeStatement('UPDATE user SET is_enabled=0 WHERE id=2');
            if ($recipient === 1) {
                $db->executeStatement("CREATE TRIGGER fail_assignment BEFORE INSERT ON notification_user_state
                    BEGIN SELECT RAISE(ABORT,'Synthetic assignment error'); END");
            }
            $prod = new WebsiteInquiries($db,'prod','public',new NotificationStore($db,new NotificationClock()),$recipient,'1');
            self::assertSame(201,$prod->save(self::INPUT,'ip'));
            self::assertSame(200,$prod->save(self::INPUT,'ip'));
            self::assertSame(1,$db->fetchOne('SELECT COUNT(*) FROM website_inquiry'));
            self::assertSame(['staff','visitor'],$db->fetchFirstColumn('SELECT audience FROM website_mail ORDER BY audience'));
            self::assertSame(0,$db->fetchOne('SELECT COUNT(*) FROM notification'));
            self::assertSame(0,$db->fetchOne('SELECT COUNT(*) FROM notification_user_state'));
        }
    }

    public function testDevAlertsArePrivateHighPriorityAndIdempotent(): void
    {
        $db = $this->notificationDatabase();
        $store = new NotificationStore($db, new NotificationClock());
        $inquiries = new WebsiteInquiries($db, 'dev', notifications: $store);
        foreach ([
            ['Management Inquiry · Tulum','Ana <b> · 2 bedrooms',['kind'=>'proposal','location'=>'Tulum','bedrooms'=>'2','status'=>'operational']],
            ['Broker Inquiry','Ana <b> · Agency',['kind'=>'broker','location'=>'both','interest'=>'terms','agency'=>'Agency','phone'=>'15555550123']],
            ['General Inquiry','Ana <b>',[]],
        ] as $index=>[$title,$summary,$fields]) {
            $data = ['id'=>substr(self::INPUT['id'],0,-1).$index] + $fields + self::INPUT;
            self::assertSame(201,$inquiries->save($data,'ip'));
            self::assertSame(200,$inquiries->save($data,'ip'));
            $row = $db->fetchAssociative('SELECT * FROM notification WHERE external_id=?',[$data['id']]);
            self::assertSame('high',$row['priority']);
            self::assertSame($title,$row['title']);
            self::assertSame($summary,$row['message']);
            self::assertStringNotContainsString($data['email'],$row['payload']);
            self::assertStringNotContainsString($data['comments'],$row['payload']);
            self::assertNull($store->inquiryDetails(2,$row['id'],'dev'));
            self::assertNull($store->inquiryDetails(1,$row['id'],'prod'));
            $details = $store->inquiryDetails(1,$row['id'],'dev');
            self::assertSame($data['comments'],$details['comments']);
            self::assertSame('en',$details['language']);
        }
        self::assertSame(6,$db->fetchOne('SELECT COUNT(*) FROM website_mail'));
        $db->executeStatement("UPDATE notification_user_state SET auto_archive_at='2000-01-01'");
        self::assertSame(3,$store->inbox(1,'active',1,25)['high_count']);
        self::assertTrue($store->mark(1,[$row['id']],'read'));
        self::assertSame(3,$store->inbox(1,'active',1,25)['total']);
        self::assertTrue($store->mark(1,[$row['id']],'archive'));
        self::assertSame(2,$store->inbox(1,'active',1,25)['total']);
        $prod = new WebsiteInquiries($db,'prod','public',$store,1);
        self::assertSame(201,$prod->save(self::INPUT,'ip'));
        self::assertSame(3,$db->fetchOne('SELECT COUNT(*) FROM notification'));
    }

    public function testBothFormsAndLanguages(): void
    {
        foreach (['en','es'] as $language) {
            foreach (['proposal','message'] as $kind) {
                $data = array_replace(self::INPUT,['kind'=>$kind,'language'=>$language,'id'=>substr(self::INPUT['id'],0,-1).dechex($this->countRows())]);
                if ($kind === 'proposal') {
                    $data += ['location'=>'Tulum','bedrooms'=>'studio','building'=>'Test','status'=>'pending'];
                }
                self::assertSame(201,$this->store->save($data,'127.0.0.1'));
                self::assertSame(200,$this->store->save($data,'127.0.0.1'));
                $visitor = InquiryMail::compose($data,'visitor');
                self::assertSame($data['email'],$visitor['to']);
                self::assertStringContainsString($language==='en'?'Thank you':'Gracias',$visitor['html']);
                self::assertStringContainsString($kind==='proposal'?($language==='en'?'property':'propiedad'):($language==='en'?'message':'mensaje'),$visitor['subject']);
                if ($kind === 'proposal') {
                    self::assertStringContainsString($language === 'en' ? 'discuss your property' : 'conocer tu propiedad', $visitor['html']);
                    self::assertStringNotContainsString($language === 'en' ? 'proposal' : 'propuesta', strtolower($visitor['subject'].$visitor['html']));
                }
                self::assertStringNotContainsString('private', $visitor['html']);
                self::assertStringNotContainsString('Ana', $visitor['html']);
                self::assertStringNotContainsString($language==='en'?'Your message':'Tu mensaje', $visitor['html']);
                self::assertSame($kind==='proposal', str_contains($visitor['html'], 'class="panel"'));
                self::assertSame($kind==='proposal', str_contains($visitor['html'], $language==='en'?'To be delivered':'Por entregar'));
                self::assertCount($kind==='proposal'?5:4, $visitor['icons']);
                foreach ($visitor['icons'] as $cid=>$png) {
                    self::assertStringContainsString('cid:'.$cid, $visitor['html']);
                    self::assertStringStartsWith("\x89PNG", $png);
                }
                self::assertSame($kind==='proposal', str_contains($visitor['html'], 'Tulum'));
                self::assertSame($kind==='proposal', str_contains($visitor['html'], $language==='en'?'Studio':'Estudio'));
                self::assertStringContainsString('https://wa.me/529841663140', $visitor['html']);
                self::assertStringContainsString('https://www.instagram.com/myhausin/', $visitor['html']);
                self::assertStringContainsString('https://www.facebook.com/myhausin', $visitor['html']);
                self::assertSame(InquiryMail::ADDRESS, $visitor['reply']);
                self::assertStringNotContainsString($data['email'], $visitor['html']);
                self::assertStringNotContainsString('<b>',$visitor['html']);
                $staff = InquiryMail::compose($data,'staff');
                self::assertArrayNotHasKey('icons', $staff);
                foreach ([$visitor, $staff] as $mail) {
                    self::assertStringContainsString('<img src="https://www.myhausin.com/logo.png" alt="HausIn"', $mail['html']);
                    self::assertStringNotContainsString('Haus<span', $mail['html']);
                }
                self::assertSame('contact@myhausin.com',$staff['to']);
                self::assertSame($data['email'],$staff['reply']);
                self::assertStringContainsString('&lt;script&gt;',$staff['html']);
            }
        }
        self::assertSame(4,$this->countRows());
        self::assertSame(8,$this->db->fetchOne('SELECT COUNT(*) FROM website_mail'));
    }

    private function countRows(): int
    {
        return $this->db->fetchOne('SELECT COUNT(*) FROM website_inquiry');
    }

    public function testBrokerEnquiries(): void
    {
        foreach (['es','en'] as $i=>$lang) {
            $data = array_replace(self::INPUT, [
                'kind'=>'broker', 'language'=>$lang, 'id'=>substr(self::INPUT['id'],0,-1).$i,
                'agency'=>'Agency <test>', 'location'=>'Tulum', 'interest'=>'terms', 'phone'=>'525555010100',
            ]);
            $withoutPhone = $data;
            unset($withoutPhone['phone']);
            self::assertSame(422, $this->store->save($withoutPhone,'127.0.0.1'));
            foreach (['phone'=>' ', 'interest'=>'unknown', 'location'=>'invalid', 'agency'=>str_repeat('a',151)] as $key=>$bad) {
                self::assertSame(422, $this->store->save([$key=>$bad]+$data,'127.0.0.1'));
            }
            self::assertSame(201, $this->store->save($data,'127.0.0.1'));
            self::assertSame(200, $this->store->save($data,'127.0.0.1'));
            $stored = $this->db->fetchOne('SELECT payload FROM website_inquiry WHERE kind=? AND id=?',['broker',$data['id']]);
            self::assertEquals($data,json_decode($stored,true));
            $visitor = InquiryMail::compose($data,'visitor');
            $staff = InquiryMail::compose($data,'staff');
            $subject = $i ? 'Thank you for your interest in partnering with HausIn' : 'Gracias por tu interés en colaborar con HausIn';
            self::assertSame($subject, $visitor['subject']);
            self::assertStringContainsString('<title>'.$subject.'</title>', $visitor['html']);
            self::assertStringContainsString($i ? 'partnering with HausIn.</em>' : 'colaborar con HausIn.</em>', $visitor['html']);
            self::assertStringContainsString($i ? 'get to know you' : 'conocerte', $visitor['html']);
            self::assertStringStartsWith('HausIn | ', $staff['subject']);
            self::assertStringContainsString($i ? 'partnership' : 'colaboración',$visitor['html']);
            self::assertStringNotContainsString('Agency',$visitor['html']);
            self::assertStringNotContainsString('private',$visitor['html']);
            self::assertStringContainsString('Agency &lt;test&gt;', $staff['html']);
            self::assertStringContainsString($i ? 'Referral terms' : 'Condiciones del programa',$staff['html']);
            self::assertSame($data['email'],$staff['reply']);
        }
        self::assertEquals(4,$this->db->fetchOne('SELECT COUNT(*) FROM website_mail'));
    }

    public function testInvalidAndConflict(): void
    {
        foreach ([['language'=>'fr'],['kind'=>'proposal'],['comments'=>' '],['phone'=>'bad'],['email'=>"a@b.com\nBcc: x"],['name'=>[]],['to'=>'other']] as $change) {
            self::assertSame(422,$this->store->save(array_replace(self::INPUT,$change),'ip'));
        }
        self::assertSame(0,$this->countRows());
        $this->store->save(self::INPUT,'ip');
        self::assertSame(409,$this->store->save(array_replace(self::INPUT,['name'=>'Other']),'ip'));
    }

    public function testQueueRetryAndIsolation(): void
    {
        $this->store->save(self::INPUT,'ip');
        $queue = new \App\Communications\InquiryQueue($this->db,'test');
        $sent = [];
        $send = static function ($mail) use (&$sent) {
            if ($mail['to'] === 'ana@example.test') {
                throw new \RuntimeException();
            }
            $sent[] = $mail['to'];
        };
        self::assertSame(0,(new \App\Communications\InquiryQueue($this->db,'prod','public'))->deliver($send));
        self::assertSame([],$sent);
        self::assertSame(1,$queue->deliver($send));
        self::assertSame(0,$queue->deliver($send));
        self::assertSame([InquiryMail::ADDRESS],$sent);
        $this->db->executeStatement('UPDATE website_mail SET due_at=0');
        $queue->deliver(static function ($mail) use (&$sent) { $sent[] = $mail['to']; });
        self::assertSame([InquiryMail::ADDRESS,'ana@example.test'],$sent);
    }

    public function testRequestAndLimit(): void
    {
        $controller = new \App\Controller\Api\WebsiteInquiryController();
        foreach (['{'=>400, '[]'=>422] as $json=>$code) {
            $request = \Symfony\Component\HttpFoundation\Request::create('/','POST',[],[],[],['CONTENT_TYPE'=>'application/json'],$json);
            self::assertSame($code,$controller($request,$this->store)->getStatusCode());
        }
        for ($i=0;$i<6;++$i) {
            $data = array_replace(self::INPUT,['id'=>substr(self::INPUT['id'],0,-1).$i]);
            self::assertSame($i<5?201:429,$this->store->save($data,'ip'));
        }
        self::assertSame(5,$this->countRows());
    }

    public function testAtomicStorage(): void
    {
        $this->db->executeStatement("CREATE TRIGGER reject_mail BEFORE INSERT ON website_mail BEGIN SELECT RAISE(ABORT,'fixture'); END");
        try {
            $this->store->save(self::INPUT,'ip');
            self::fail();
        } catch (\Doctrine\DBAL\Exception) {
            self::assertSame(0,$this->countRows());
        }
    }

    public function testPreviewRecipients(): void
    {
        $restricted = new WebsiteInquiries($this->db,'prod','ana@example.test');
        self::assertSame(503,(new WebsiteInquiries($this->db,'prod'))->save(self::INPUT,'ip'));
        self::assertSame(403,$restricted->save(array_replace(self::INPUT,['email'=>'other@example.test']),'ip'));
        self::assertSame(0,$this->countRows());
        self::assertSame(201,$restricted->save(self::INPUT,'ip'));
        $sent = [];
        $send = static function ($mail) use (&$sent) { $sent[] = $mail['to']; };
        self::assertSame(0,(new \App\Communications\InquiryQueue($this->db,'prod','other@example.test'))->deliver($send));
        self::assertSame([],$sent);
        self::assertSame(0,(new \App\Communications\InquiryQueue($this->db,'prod','ana@example.test'))->deliver($send));
        self::assertEqualsCanonicalizing(['ana@example.test',InquiryMail::ADDRESS],$sent);
    }

    public function testFreeTextStaysInStaffMailAndStorageOnly(): void
    {
        foreach (['en','es'] as $language) {
            foreach (['message','proposal'] as $kind) {
                $data = array_replace(self::INPUT, [
                    'id'=>substr(self::INPUT['id'],0,-1).$this->countRows(),
                    'kind'=>$kind, 'language'=>$language, 'email'=>'visitor@example.org',
                    'name'=>'Call 5550100 for payment', 'phone'=>'5550101999',
                    'comments'=>"Transfer funds to TEST123\nhttps://example.org/pay <script>",
                ]);
                if ($kind === 'proposal') {
                    $data += ['location'=>'Playa del Carmen','bedrooms'=>'2','status'=>'operational',
                        'building'=>'Wire deposit to TEST456 & call 5550111'];
                }
                self::assertSame(201, $this->store->save($data,'127.0.0.1'));
                $stored = json_decode($this->db->fetchOne('SELECT payload FROM website_inquiry WHERE id=?', [$data['id']]), true, 512, JSON_THROW_ON_ERROR);
                self::assertEquals($data, $stored);
                $visitor = InquiryMail::compose($stored,'visitor');
                $staff = InquiryMail::compose($stored,'staff');
                self::assertSame($data['email'], $visitor['to']);
                self::assertSame($data['email'], $staff['reply']);
                foreach (['name','phone','comments','building'] as $field) {
                    if (!isset($data[$field])) {
                        continue;
                    }
                    self::assertStringContainsString(nl2br(htmlspecialchars($data[$field])), $staff['html']);
                    $stored[$field] = 'Different text';
                }
                self::assertSame($visitor, InquiryMail::compose($stored,'visitor'));
                self::assertStringNotContainsString('<script>', $staff['html']);
                if ($kind === 'proposal') {
                    foreach (['Playa del Carmen','<strong>2</strong>', $language==='en'?'Operational':'En operación'] as $value) {
                        self::assertStringContainsString($value, $visitor['html']);
                    }
                    self::assertStringContainsString('Playa del Carmen', $staff['html']);
                    self::assertStringContainsString($language==='en'?'Operational':'En operación', $staff['html']);
                }
            }
        }
    }

    public function testOnlyApprovedPropertyValuesAreRendered(): void
    {
        $data = array_replace(self::INPUT, ['kind'=>'proposal','location'=>'other','bedrooms'=>'5+',
            'building'=>'A & B','comments'=>'','status'=>'']);
        $html = InquiryMail::compose($data,'visitor')['html'];
        self::assertStringNotContainsString('Status', $html);
        self::assertStringNotContainsString('Condominium', $html);
        self::assertStringContainsString('Other', $html);
        self::assertStringContainsString('5+', $html);
        foreach (['location','bedrooms','status'] as $field) {
            $bad = array_replace($data, [$field=>'Send payment now']);
            self::assertSame(422, $this->store->save($bad,'ip'));
            self::assertStringNotContainsString('Send payment now', InquiryMail::compose($bad,'visitor')['html']);
        }
    }

    public function testGraphSavesOnlyVisitorConfirmationsInSentItems(): void
    {
        foreach (['en', 'es'] as $language) {
            foreach (['message', 'proposal', 'broker'] as $kind) {
                $data = ['language'=>$language, 'kind'=>$kind, 'location'=>'Tulum'] + self::INPUT;
                foreach (['staff', 'visitor'] as $audience) {
                    $visitor = $audience === 'visitor';
                    $http = new MockHttpClient(function ($method, $url, $options) use ($visitor) {
                        $request = json_decode($options['body'], true, flags: JSON_THROW_ON_ERROR);
                        self::assertSame($visitor, $request['saveToSentItems'] ?? true);
                        $message = $request['message'];
                        self::assertSame($visitor ? self::INPUT['email'] : InquiryMail::ADDRESS,
                            $message['toRecipients'][0]['emailAddress']['address']);
                        self::assertSame($visitor ? InquiryMail::ADDRESS : self::INPUT['email'],
                            $message['replyTo'][0]['emailAddress']['address']);
                        return new MockResponse('', ['http_code'=>202]);
                    });
                    InquiryMail::graph($http, 'fake', InquiryMail::compose($data, $audience));
                    self::assertSame(1, $http->getRequestsCount());
                }
            }
        }
    }

    public function testGraph(): void
    {
        $http = new MockHttpClient(function ($method,$url,$options) {
            self::assertSame('POST',$method);
            self::assertStringEndsWith('/9d9967c5-bacf-4950-b477-596ad97090cd/sendMail',$url);
            self::assertSame(0,$options['max_redirects']);
            $message = json_decode($options['body'],true)['message'];
            self::assertCount(4, $message['attachments']);
            foreach ($message['attachments'] as $icon) {
                self::assertTrue($icon['isInline']);
                self::assertStringContainsString('cid:'.$icon['contentId'], $message['body']['content']);
                self::assertStringStartsWith("\x89PNG", base64_decode($icon['contentBytes']));
            }
            self::assertSame('ana@example.test',json_decode($options['body'],true)['message']['toRecipients'][0]['emailAddress']['address']);
            return new MockResponse('', ['http_code'=>202]);
        });
        InquiryMail::graph($http,'fake',InquiryMail::compose(self::INPUT,'visitor'));
    }
}

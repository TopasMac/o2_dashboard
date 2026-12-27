<?php
namespace App\Tests\Service;

use App\Communications\{WebsiteInquiries, InquiryMail};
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
                self::assertStringContainsString($kind==='proposal'?($language==='en'?'proposal':'propuesta'):($language==='en'?'message':'mensaje'),$visitor['subject']);
                self::assertStringContainsString('private &lt;script&gt;', $visitor['html']);
                self::assertStringContainsString('Ana &lt;b&gt;', $visitor['html']);
                self::assertStringContainsString($language==='en'?'Your message':'Tu mensaje', $visitor['html']);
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

    public function testOptionalProposalFieldsAndUntrustedText(): void
    {
        $data = array_replace(self::INPUT, ['kind'=>'proposal','location'=>'other','bedrooms'=>'5+',
            'building'=>'A & B','comments'=>'','status'=>'']);
        $html = InquiryMail::compose($data,'visitor')['html'];
        self::assertStringNotContainsString('Your message', $html);
        self::assertStringNotContainsString('Status', $html);
        self::assertStringContainsString('A &amp; B', $html);
        self::assertStringContainsString('5+', $html);
        $withoutBuilding = InquiryMail::compose(array_replace($data, ['building'=>'','status'=>'pending']), 'visitor')['html'];
        self::assertStringNotContainsString('Condominium', $withoutBuilding);
        self::assertMatchesRegularExpression('~Location</span>.*?</tr>\s*<tr>.*?Bedrooms</span>.*?Status</span>~s', $withoutBuilding);
        $data['comments'] = "First line\nhttps://example.org/test";
        $html = InquiryMail::compose($data,'visitor')['html'];
        self::assertStringContainsString('First line<br', $html);
        self::assertStringNotContainsString('example.org', $html);
        self::assertStringContainsString('example.org', InquiryMail::compose($data,'staff')['html']);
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

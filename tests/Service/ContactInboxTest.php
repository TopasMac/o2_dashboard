<?php
namespace App\Tests\Service;

use App\Communications\{ContactGraph, ContactInbox};
use Doctrine\DBAL\{DriverManager, Connection};
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpClient\MockHttpClient;
use Symfony\Component\HttpClient\Response\MockResponse;

final class ContactInboxTest extends TestCase
{
    private Connection $db;
    private const MESSAGE = ['id'=>'a','subject'=>'Test','from'=>null,'body'=>['content'=>'Hello','contentType'=>'text'],
        'receivedDateTime'=>'2026-12-27T12:00:00Z','isRead'=>false];

    protected function setUp(): void
    {
        $this->db = DriverManager::getConnection(['driver'=>'pdo_sqlite','memory'=>true]);
        $this->db->executeStatement('CREATE TABLE communications_checkpoint (id INT PRIMARY KEY, revision INT, cursor_url TEXT, since_utc TEXT)');
        $this->db->executeStatement('INSERT INTO communications_checkpoint VALUES (1,0,NULL,NULL)');
        $this->db->executeStatement('CREATE TABLE communications_inbox (message_key TEXT PRIMARY KEY, payload TEXT, received_at INT)');
    }

    private function page(array $items, int $n): MockResponse
    {
        return new MockResponse(json_encode(['value'=>$items,'@odata.deltaLink'=>ContactGraph::DELTA.'?$deltatoken='.$n]));
    }

    public function testPartial(): void
    {
        $client = new MockHttpClient([$this->page([['id'=>'a']],1), new MockResponse(json_encode(self::MESSAGE)),
            $this->page([['id'=>'a','isRead'=>true]],2)]);
        $sync = new ContactInbox($this->db);
        $sync->page($client,'fake',0);
        $sync->page($client,'fake',0);
        $this->assertEquals(array_replace(self::MESSAGE,['isRead'=>true]), json_decode($this->db->fetchOne('SELECT payload FROM communications_inbox'),true));
        $this->assertSame(2,$this->db->fetchOne('SELECT revision FROM communications_checkpoint'));
    }

    public function testFailure(): void
    {
        $client = new MockHttpClient([$this->page([self::MESSAGE,['id'=>'b']],1),new MockResponse('{}',['http_code'=>503])]);
        try {
            (new ContactInbox($this->db))->page($client,'fake',0);
            self::fail();
        } catch (\RuntimeException) {
            self::assertSame(0,$this->db->fetchOne('SELECT revision FROM communications_checkpoint'));
            self::assertSame(0,$this->db->fetchOne('SELECT COUNT(*) FROM communications_inbox'));
        }
    }

    public function testWriteRollback(): void
    {
        $this->db->executeStatement("CREATE TRIGGER reject_insert BEFORE INSERT ON communications_inbox BEGIN SELECT RAISE(ABORT,'fixture'); END");
        $client = new MockHttpClient([$this->page([self::MESSAGE],1)]);
        try {
            (new ContactInbox($this->db))->page($client,'fake',0);
            self::fail();
        } catch (\Doctrine\DBAL\Exception) {
            self::assertSame(0,$this->db->fetchOne('SELECT revision FROM communications_checkpoint'));
            self::assertNull($this->db->fetchOne('SELECT cursor_url FROM communications_checkpoint'));
        }
    }

    public function testRace(): void
    {
        $client = new MockHttpClient(function () {
            $this->db->executeStatement('UPDATE communications_checkpoint SET revision=1');
            return $this->page([self::MESSAGE],1);
        });
        $this->expectException(\RuntimeException::class);
        (new ContactInbox($this->db))->page($client,'fake',0);
    }
}

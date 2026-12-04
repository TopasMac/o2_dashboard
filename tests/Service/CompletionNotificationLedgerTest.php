<?php
namespace App\Tests\Service;

use App\Service\{CompletionNotificationConfig, CompletionNotificationDelivery, CompletionNotificationDispatcher, CompletionNotificationStore};
use Doctrine\DBAL\{DriverManager, Schema\Schema};
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;
use Symfony\Component\HttpClient\MockHttpClient;

final class CompletionNotificationLedgerTest extends TestCase
{
    public function testMigrationSuppressionDeduplicationRollbackAndRetry(): void
    {
        $port = getenv('COMPLETION_DISPOSABLE_MYSQL_PORT');
        if (!$port) self::markTestSkipped('Requires empty disposable MySQL on separate port.');
        self::assertNotSame('3308', $port);
        $db = DriverManager::getConnection(['driver'=>'pdo_mysql','host'=>'127.0.0.1','port'=>(int)$port,'user'=>'root','password'=>'','dbname'=>'owners2_dev']);
        self::assertSame([], $db->createSchemaManager()->listTableNames());
        $db->executeStatement('CREATE TABLE hk_cleanings (id INT PRIMARY KEY, status VARCHAR(20), done_at DATETIME NULL, completion_recorded_at DATETIME NULL)');
        $db->executeStatement('CREATE TABLE service_job (id INT PRIMARY KEY, status VARCHAR(20), done_at DATETIME NULL)');
        $db->executeStatement("INSERT INTO hk_cleanings VALUES (1, 'done', NULL, NULL), (2, 'pending', NULL, NULL)");
        require_once dirname(__DIR__,2).'/migrations/Version20261203000200.php';
        $migration = new \DoctrineMigrations\Version20261203000200($db, new NullLogger()); $migration->up(new Schema());
        foreach ($migration->getSql() as $sql) $db->executeStatement($sql->getStatement());
        self::assertSame('historical', $db->fetchOne("SELECT state FROM completion_notification WHERE event_id='cleaning:1'"));
        $store = new CompletionNotificationStore($db);
        $store->record(['event_id'=>'cleaning:2'], true);
        $store->record(['event_id'=>'cleaning:2'], false); // Admin first, worker after reopen.
        self::assertSame('suppressed', $db->fetchOne("SELECT state FROM completion_notification WHERE event_id='cleaning:2'"));
        $db->beginTransaction(); $store->record(['event_id'=>'cleaning:3'], false); $db->rollBack();
        self::assertFalse($db->fetchOne("SELECT state FROM completion_notification WHERE event_id='cleaning:3'"));
        $store->record(['event_id'=>'service_job:2'], false); // Same ID in different table is independent.
        $dir = sys_get_temp_dir().'/completion-ledger-'.bin2hex(random_bytes(6)); mkdir($dir,0700);
        file_put_contents($dir.'/.env.powerautomate.local', "HAUSIN_PA_ENABLED=1\n");
        try {
            $config = new CompletionNotificationConfig($dir,'dev');
            $delivery = $this->getMockBuilder(CompletionNotificationDelivery::class)->setConstructorArgs([new MockHttpClient(),$config])->onlyMethods(['send'])->getMock();
            $delivery->expects(self::exactly(2))->method('send')->with(['event_id'=>'service_job:2'])->willReturnCallback(function () use (&$attempt) { if (!isset($attempt)) { $attempt = 1; throw new \RuntimeException('Synthetic failure'); } });
            $dispatcher = new CompletionNotificationDispatcher($db,$config,$delivery,new NullLogger());
            self::assertSame(0,$dispatcher->dispatch());
            self::assertSame(0,$dispatcher->dispatch()); // Backoff, no immediate repeated HTTP.
            $db->executeStatement('UPDATE completion_notification SET next_attempt_at=NULL');
            self::assertSame(1,$dispatcher->dispatch());
            $store->record(['event_id'=>'service_job:2'],false);
            self::assertSame(0,$dispatcher->dispatch());
            self::assertSame('delivered',$db->fetchOne("SELECT state FROM completion_notification WHERE event_id='service_job:2'"));
            $store->record(['event_id'=>'service_job:2:recompleted'],false);
            $failingDelivery = $this->createMock(CompletionNotificationDelivery::class);
            $failingDelivery->expects(self::exactly(3))->method('send')->with(['event_id'=>'service_job:2:recompleted'])
                ->willThrowException(new \App\Service\CompletionDeliveryException(true));
            $dispatcher = new CompletionNotificationDispatcher($db,$config,$failingDelivery,new NullLogger());
            for ($attempt = 1; $attempt <= 3; ++$attempt) {
                self::assertSame(0, $dispatcher->dispatch());
                self::assertSame($attempt, (int) $db->fetchOne("SELECT attempts FROM completion_notification WHERE event_id='service_job:2:recompleted'"));
                $db->executeStatement('UPDATE completion_notification SET next_attempt_at=NULL');
            }
            self::assertSame('failed', $db->fetchOne("SELECT state FROM completion_notification WHERE event_id='service_job:2:recompleted'"));
            self::assertSame(0, $dispatcher->dispatch());
        } finally { unlink($dir.'/.env.powerautomate.local'); rmdir($dir); }
    }
}

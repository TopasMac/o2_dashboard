<?php
namespace App\Tests\Service;

use App\Entity\{HKCleanings, Unit, User};
use App\EventListener\CompletionNotificationListener;
use App\Service\{CompletionNotificationConfig, CompletionNotificationStore};
use Doctrine\DBAL\Connection;
use Doctrine\ORM\{EntityManagerInterface, UnitOfWork, Event\PostUpdateEventArgs};
use PHPUnit\Framework\TestCase;

final class CompletionNotificationListenerTest extends TestCase
{
    public function testOnlyDoneTransitionIsCapturedAndAdminIsSuppressed(): void
    {
        $dir=sys_get_temp_dir().'/completion-listener-'.bin2hex(random_bytes(6)); mkdir($dir,0700);
        file_put_contents($dir.'/.env.powerautomate.local',"HAUSIN_PA_ENABLED=1\n");
        try {
            $unit=(new Unit())->setUnitName('Synthetic'); (new \ReflectionProperty($unit,'id'))->setValue($unit,1);
            $task=(new HKCleanings())->setUnit($unit)->setStatus('done')->setDoneByUser((new User())->setRoles(['ROLE_ADMIN']));
            (new \ReflectionProperty($task,'id'))->setValue($task,42);
            $task->setCompletionRecordedAt(new \DateTimeImmutable('2026-12-03T20:00:00Z'));
            $uow=$this->createMock(UnitOfWork::class);
            $uow->method('getEntityChangeSet')->willReturnOnConsecutiveCalls(['assignNotes'=>['a','b']],['completionRecordedAt'=>[null,$task->getCompletionRecordedAt()]],['status'=>['pending','done']]);
            $uow->method('getScheduledEntityInsertions')->willReturn([]); $uow->method('getScheduledEntityUpdates')->willReturn([]);
            $em=$this->createMock(EntityManagerInterface::class); $em->method('getUnitOfWork')->willReturn($uow);
            $db=$this->createMock(Connection::class); $em->method('getConnection')->willReturn($db);
            $store=$this->createMock(CompletionNotificationStore::class);
            $store->expects(self::once())->method('record')->with(self::callback(fn($p)=>str_starts_with($p['event_id'], 'cleaning:42:')),true);
            $listener=new CompletionNotificationListener(new CompletionNotificationConfig($dir,'dev'),$store);
            for($i=0;$i<3;$i++) $listener->postUpdate(new PostUpdateEventArgs($task,$em));
        } finally { unlink($dir.'/.env.powerautomate.local'); rmdir($dir); }
    }
}

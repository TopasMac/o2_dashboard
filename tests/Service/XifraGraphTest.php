<?php
namespace App\Tests\Service;

use App\Communications\XifraGraph;
use App\Service\{XifraMail,NotificationStore,NotificationClock,BookingOrigin};
use App\Entity\AllBookings;
use App\EventListener\FrontDeskBookingListener;
use App\Tests\Support\NotificationDatabase;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\Event\PostPersistEventArgs;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;
use Symfony\Component\HttpClient\{MockHttpClient,Response\MockResponse};
use Symfony\Contracts\HttpClient\HttpClientInterface;

final class XifraGraphTest extends TestCase
{
    public function testActivation(): void
    {
        $at = '2020-01-01T14:00:00Z';
        foreach ([['0',$at],['1',''],['1','2020-02-31T00:00:00Z'],['1','2999-01-01T00:00:00Z'],['true',$at]] as [$flag,$time]) {
            self::assertFalse((new XifraGraph($flag,$time,'/fixture',false))->eligible(time()-1));
        }
        $graph = new XifraGraph('1',$at,'/fixture',false);
        foreach ([null,strtotime($at)-1,strtotime($at),time()+3600] as $time) self::assertFalse($graph->eligible($time));
        self::assertTrue($graph->eligible(strtotime($at)+1));
        self::assertFalse((new XifraGraph('1',$at,'/fixture',true))->eligible(time()-1));
    }

    public function testCommittedOnlyOnce(): void
    {
        foreach ([202,403,503] as $code) {
            $http = new MockHttpClient($response = new MockResponse('', ['http_code'=>$code]));
            $graph = new class('1','2020-01-01T14:00:00Z','/fixture',false,$http) extends XifraGraph {
                protected function token(HttpClientInterface $http): string { return 'fixture'; }
            };
            $db = NotificationDatabase::create();
            $db->executeStatement("CREATE TABLE all_bookings AS SELECT CAST(1 AS INTEGER) AS id, 54 AS unit_id, 'Upcoming' AS status,
                'New' AS guest_type, 'Synthetic Middle Guest' AS guest_name, 2 AS guests, '2099-11-19' AS check_in, '2099-12-17' AS check_out");
            $mail = new XifraMail($db,new NullLogger(),null,'prod',$graph);
            $listener = new FrontDeskBookingListener(new NotificationStore($db,new NotificationClock()),1,new NullLogger(),$mail);
            $booking = (new AllBookings())->setUnitId(54)->setUnitName('Xifra_5C')->setStatus('Upcoming')->setSource('Airbnb')
                ->setGuestType('New')->setGuestName('Synthetic Middle Guest')->setGuests(2)
                ->setCheckIn(new \DateTimeImmutable('2099-11-19'))->setCheckOut(new \DateTimeImmutable('2099-12-17'));
            (new \ReflectionProperty($booking,'id'))->setValue($booking,1);
            self::assertSame([], $mail->metadata($booking));
            BookingOrigin::record($booking,'2020-01-01');
            self::assertSame([], $mail->metadata($booking));
            BookingOrigin::record($booking,'2020-01-02');
            self::assertSame([], $mail->metadata($booking,false,false));
            $booking->setConfirmedAt(new \DateTimeImmutable('2020-01-01T14:00:01Z'));
            self::assertTrue($mail->metadata($booking,true)['xifra_graph']);
            self::assertSame([], $mail->metadata($booking,true,false));
            $args = new PostPersistEventArgs($booking,$this->createMock(EntityManagerInterface::class));
            $db->beginTransaction();
            $listener->postPersist($args);
            $listener->postPersist($args);
            $mail->finish();
            self::assertSame(0,$http->getRequestsCount());
            $db->commit();
            $mail->finish();
            self::assertFalse($mail->deliver(1,true));
            self::assertFalse($mail->deliver(1));
            self::assertSame(1,$http->getRequestsCount());
            self::assertSame('POST',$response->getRequestMethod());
            self::assertSame('https://graph.microsoft.com/v1.0/users/notifications@myhausin.com/sendMail',$response->getRequestUrl());
            $request = json_decode($response->getRequestOptions()['body'],true);
            self::assertTrue($request['saveToSentItems']);
            self::assertSame([['emailAddress'=>['address'=>'xifrarecepcion@gmail.com']]],$request['message']['toRecipients']);
            self::assertSame('admin@myhausin.com',$request['message']['replyTo'][0]['emailAddress']['address']);
            $message = $request['message'];
            self::assertSame('Nueva Reserva - Xifra 5C',$message['subject']);
            self::assertSame('HTML',$message['body']['contentType']);
            self::assertStringContainsString('<strong>Nombre:</strong> Synthetic Guest',$message['body']['content']);
            self::assertCount(1,$message['attachments']);
            $logo = $message['attachments'][0];
            self::assertSame('#microsoft.graph.fileAttachment',$logo['@odata.type']);
            self::assertTrue($logo['isInline']);
            self::assertSame('image/png',$logo['contentType']);
            self::assertSame(file_get_contents(dirname(__DIR__,2).'/website/public/logo.png'),base64_decode($logo['contentBytes'],true));
            self::assertStringContainsString('cid:'.$logo['contentId'],$message['body']['content']);
            $history = json_decode($db->fetchOne('SELECT payload FROM notification'),true)['deliveries'] ?? [];
            if ($code === 202) {
                self::assertSame($message['subject'],$history[0]['subject']);
                self::assertSame("Departamento: 5C\nNombre: Synthetic Guest\nPax: 2\nCheck In: 19/Nov\nCheck Out: 17/Dic",$history[0]['body']);
            } else {
                self::assertSame([], $history);
            }
            self::assertSame($code===202?'Xifra · Accepted':'Xifra · Check delivery',$db->fetchOne('SELECT title FROM notification'));
        }
    }
}

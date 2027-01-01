<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Entity\AllBookings;
use App\EventListener\FrontDeskBookingListener;
use App\Service\{NotificationClock, NotificationStore, XifraMail};
use App\Tests\Support\NotificationDatabase;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\Event\PostPersistEventArgs;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;
use Symfony\Component\Mailer\Transport\TransportInterface;
use Symfony\Component\Mime\Email;

final class XifraMailTest extends TestCase
{
    public function testDelivery(): void
    {
        $messages = [];
        $smtp = $this->createMock(TransportInterface::class);
        $smtp->expects(self::exactly(3))->method('send')->willReturnCallback(
            function (Email $email) use (&$messages) {
                $messages[] = $email;
                return null;
            }
        );
        $this->exercise($smtp);
        foreach (['4C', '5A', '5C'] as $i => $unit) {
            $mail = $messages[$i];
            self::assertSame("Nueva Reserva - Xifra $unit", $mail->getSubject());
            self::assertSame('notifications@myhausin.com', $mail->getFrom()[0]->getAddress());
            self::assertSame('admin@myhausin.com', $mail->getReplyTo()[0]->getAddress());
            self::assertSame('xifrarecepcion@gmail.com', $mail->getTo()[0]->getAddress());
            $summary = "Departamento: $unit\nNombre: Synthetic Guest\nPax: 2\nCheck In: 19/Nov\nCheck Out: 17/Dic";
            self::assertStringContainsString($summary, $mail->getTextBody());
            self::assertStringContainsString("HausIn\nRental Management Services\nAntónio Pedro\n+52 984 165 3140", $mail->getTextBody());
            $html = $mail->getHtmlBody();
            foreach (explode("\n", $summary) as $line) {
                [$label,$value] = explode(': ', $line);
                self::assertStringContainsString("<strong>$label:</strong> $value", $html);
            }
            self::assertStringContainsString('Nueva Reserva</h1>', $html);
            self::assertStringContainsString('Rental Management Services', $html);
            self::assertStringContainsString('António Pedro', $html);
            self::assertStringContainsString('href="tel:+529841653140"', $html);
            self::assertStringContainsString('+52 984 165 3140', $html);
            self::assertStringNotContainsString('https://', $html);
            self::assertCount(1, $mail->getAttachments());
            $logo = $mail->getAttachments()[0];
            self::assertStringContainsString('src="cid:'.$logo->getContentId().'"', $html);
            self::assertStringContainsString('alt="HausIn"', $html);
            self::assertSame(file_get_contents(dirname(__DIR__,2).'/website/public/logo.png'), $logo->getBody());
            $mime = $mail->toString();
            foreach (['multipart/related', 'multipart/alternative', 'Content-Disposition: inline', 'Content-ID: <'.$logo->getContentId().'>'] as $part) {
                self::assertStringContainsString($part, $mime);
            }
        }
    }

    public function testTemplateEscapesDynamicValues(): void
    {
        $message = \App\Communications\XifraMessage::render('5C', 'O\'Neil & <img>', 2, '<b>19</b>', '17/Dic');
        self::assertStringContainsString('O&#039;Neil &amp; &lt;img&gt;', $message['html']);
        self::assertStringContainsString('&lt;b&gt;19&lt;/b&gt;', $message['html']);
        self::assertSame(1, substr_count($message['html'], '<img'));
        self::assertStringContainsString("O'Neil & <img>", $message['summary']);
    }

    public function testFailureRetryAndExplicitResend(): void
    {
        $db = NotificationDatabase::create();
        $db->executeStatement("CREATE TABLE all_bookings AS SELECT CAST(1 AS INTEGER) AS id, 54 AS unit_id, 'Upcoming' AS status,
            'New' AS guest_type, 'Synthetic' AS guest_name, 2 AS guests, '2027-11-19' AS check_in, '2027-12-17' AS check_out");
        $store = new NotificationStore($db, new NotificationClock());
        $event = ['source'=>'owners2','notification_type'=>'front_desk_booking','external_id'=>'1',
            'unit_id'=>54,'unit_name'=>'Xifra_5C','guest_name'=>'Synthetic','xifra_mailpit'=>true];
        $id = $store->import($event,1)[1]['id'];
        $smtp = $this->createMock(TransportInterface::class);
        $smtp->expects(self::exactly(3))->method('send')->willReturnCallback(function () {
            static $failed = false;
            if (!$failed) {
                $failed = true;
                throw new \RuntimeException('SMTP unavailable');
            }
            return null;
        });
        $mail = new XifraMail($db,new NullLogger(),$smtp);
        $mail->queue($id);
        $mail->finish();
        self::assertSame('Xifra · Check delivery',$store->inbox(1,'active',1,10)['items'][0]['title']);
        self::assertTrue($mail->deliver($id,true));
        self::assertFalse($mail->deliver($id,true));
        self::assertTrue($mail->deliver($id,false,true));
        $history = json_decode($db->fetchOne('SELECT payload FROM notification'),true)['deliveries'];
        self::assertCount(2,$history);
        foreach ($history as $entry) {
            self::assertSame('Nueva Reserva - Xifra 5C', $entry['subject']);
            self::assertSame("Departamento: 5C\nNombre: Synthetic\nPax: 2\nCheck In: 19/Nov\nCheck Out: 17/Dic", $entry['body']);
        }
    }

    public function testMailpit(): void
    {
        if (getenv('XIFRA_MAILPIT_TEST') !== '1') self::markTestSkipped('Explicit Mailpit test only.');
        $this->exercise(null);
    }

    private function exercise(?TransportInterface $transport): void
    {
        $db = NotificationDatabase::create();
        $db->executeStatement('CREATE TABLE all_bookings (id INTEGER PRIMARY KEY, unit_id INTEGER, status TEXT, guest_type TEXT, guest_name TEXT, guests INTEGER, check_in TEXT, check_out TEXT)');
        $store = new NotificationStore($db, new NotificationClock());
        $mail = new XifraMail($db, new NullLogger(), $transport);
        $listener = new FrontDeskBookingListener($store, 0, new NullLogger(), $mail);
        $em = $this->createMock(EntityManagerInterface::class);
        foreach ([53,46,54,53,46,54,53,46] as $i=>$unit) {
            $id = $i + 1;
            $booking = (new AllBookings())->setUnitId($unit)->setUnitName('Xifra_'.XifraMail::UNITS[$unit])
                ->setStatus($id === 4 ? 'Cancelled' : 'Upcoming')->setGuestType($id === 5 ? 'Owner' : 'Airbnb_guest')
                ->setGuestName('Synthetic Middle Guest (2 pax)')->setGuests($id === 6 ? 0 : 2)
                ->setCheckIn(new \DateTimeImmutable('2027-11-19'))->setCheckOut(new \DateTimeImmutable('2027-12-17'));
            (new \ReflectionProperty($booking,'id'))->setValue($booking,$id);
            $db->beginTransaction();
            $db->insert('all_bookings',['id'=>$id,'unit_id'=>$unit,'status'=>$booking->getStatus(),'guest_type'=>$booking->getGuestType(),
                'guest_name'=>'Synthetic Middle Guest (2 pax)','guests'=>$booking->getGuests(),'check_in'=>'2027-11-19','check_out'=>'2027-12-17']);
            $args = new PostPersistEventArgs($booking,$em);
            $listener->postPersist($args);
            $listener->postPersist($args);
            $mail->finish();
            if ($id === 7) $db->rollBack();
            else $db->commit();
            if ($id === 8) $db->update('all_bookings',['status'=>'Cancelled'],['id'=>$id]);
        }
        $mail->finish();
        $mail->finish();
        self::assertSame(3,(int)$db->fetchOne("SELECT COUNT(*) FROM notification WHERE title='Xifra · Sent to Mailpit'"));
        $active = $store->inbox(1,'active',1,10);
        self::assertSame(4, $active['total']);
        self::assertSame(4, $active['unread_count']);
        self::assertSame(3, count(array_filter($active['items'], fn($item) => $item['priority'] === 'normal' && !empty($item['payload']['deliveries']))));
        self::assertSame(1,$store->inbox(1,'active',1,10)['high_count']);
    }
}

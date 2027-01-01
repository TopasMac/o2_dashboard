<?php

declare(strict_types=1);

namespace App\Service;

use App\Communications\XifraGraph;
use App\Communications\XifraMessage;
use Symfony\Component\Mime\Part\DataPart;
use App\Entity\AllBookings;
use Doctrine\DBAL\Connection;
use Psr\Log\LoggerInterface;
use Symfony\Component\DependencyInjection\Attribute\When;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\Mailer\Transport\Smtp\EsmtpTransport;
use Symfony\Component\Mailer\Transport\TransportInterface;
use Symfony\Component\Mime\Email;

/** The notification is committed with the booking and doubles as the recovery record. */
#[When(env: 'dev')]
final class XifraMail
{
    public const UNITS = [53=>'4C', 46=>'5A', 54=>'5C'];
    private const MONTHS = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
    private const TO = XifraGraph::TO;
    private array $pending = [];

    public function __construct(
        private readonly Connection $db,
        private readonly LoggerInterface $logger,
        private readonly ?TransportInterface $transport = null,
        private readonly string $environment = 'dev',
        private readonly ?XifraGraph $graph = null,
    ) {}

    public function metadata(AllBookings $booking, bool $confirmed = false, bool $newEvent = true): array
    {
        if (!isset(self::UNITS[$booking->getUnitId()])) return [];
        if ($this->environment === 'dev') return ['xifra_mailpit'=>true];
        if (!$newEvent) return [];
        $origin = $confirmed
            ? $booking->getConfirmedAt()?->getTimestamp() : BookingOrigin::timestamp($booking);
        if ($this->environment !== 'prod' || !$this->graph?->eligible($origin)) return [];
        return ['xifra_graph'=>true,'activated_at'=>$this->graph->activation,'booking_origin'=>$origin];
    }

    public function queue(int $id): void
    {
        $this->pending[$id] = true;
    }

    #[AsEventListener(event: 'kernel.terminate')]
    #[AsEventListener(event: 'console.terminate')]
    public function finish(): void
    {
        if (!$this->pending || $this->db->isTransactionActive()) return;
        $ids = array_keys($this->pending);
        $this->pending = [];
        foreach ($ids as $id) {
            try {
                $this->submit($id, false, false);
            } catch (\Throwable $error) {
                $this->logger->warning('Xifra mail requires review for notification {id}: {reason}', ['id'=>$id,'reason'=>$error::class]);
            }
        }
    }

    private static function date(string $iso): string
    {
        $date = new \DateTimeImmutable($iso);
        return $date->format('d').'/'.self::MONTHS[(int)$date->format('n')-1];
    }

    public function deliver(int $id, bool $retry = false, bool $resend = false): bool
    {
        // Only the local Mailpit command can submit by ID.
        return $this->environment === 'dev' && $this->submit($id, $retry, $resend);
    }

    private function submit(int $id, bool $retry, bool $resend): bool
    {
        if ($this->db->isTransactionActive()) return false;
        $row = $this->db->fetchAssociative("SELECT n.payload,n.title,b.unit_id,b.status,b.guest_type,b.guest_name,b.guests,b.check_in,b.check_out
            FROM notification n JOIN all_bookings b ON b.id=n.external_id
            WHERE n.id=? AND n.source='owners2' AND n.notification_type='front_desk_booking'", [$id]);
        if (!$row || !isset(self::UNITS[$row['unit_id']])) return false;
        $payload = json_decode($row['payload'], true, flags: JSON_THROW_ON_ERROR);
        if ((int)$row['unit_id'] !== $payload['unit_id']) return false;
        $production = $this->environment === 'prod';
        if ($production) {
            if ($retry || $resend || !$this->graph || empty($payload['xifra_graph']) || !empty($payload['deliveries'])
                || ($payload['activated_at'] ?? null) !== $this->graph->activation
                || !$this->graph->eligible($payload['booking_origin'] ?? null)) return false;
        } elseif ($this->environment !== 'dev' || empty($payload['xifra_mailpit'])) return false;
        $allowed = $retry ? ['New Booking','Xifra · Check delivery','Xifra · Review guest details'] : ['New Booking'];
        if ($resend) $allowed = ['Xifra · Sent to Mailpit'];
        if (!in_array($row['title'], $allowed, true)) return false;
        $status = strtolower(trim((string)$row['status']));
        if (in_array($status,['cancelled','canceled','expired','past'],true)) {
            if ($resend) return false;
            $this->archive($id, 'Xifra · Skipped', $payload);
            return false;
        }
        $guest = trim((string)$row['guest_name']);
        $pax = (int)$row['guests'];
        if (($production && ($guest !== $payload['guest_name'] || $pax !== (int)$payload['guests']
                || substr($row['check_in'],0,10) !== $payload['check_in']
                || substr($row['check_out'],0,10) !== $payload['check_out']
                || $payload['check_out'] <= (new \DateTimeImmutable('now',new \DateTimeZone('America/Cancun')))->format('Y-m-d')))
            || !in_array($status,['upcoming','ongoing','active','confirmed'],true)
            || in_array(strtolower(trim((string)$row['guest_type'])),['owner','block','hold'],true)
            || !$guest || !strcasecmp($guest,'Missing email') || preg_match('/[\r\n]/',$guest)
            || $pax < 1 || !$row['check_in'] || $row['check_out'] <= $row['check_in']) {
            if ($resend) return false;
            $this->db->update('notification',['title'=>'Xifra · Review guest details'],['id'=>$id,'title'=>$row['title']]);
            return false;
        }
        $parts = preg_split('/\s+/u', trim(preg_replace('/\s+\([^()]*\)$/u', '', $guest)));
        $guest = count($parts) > 1 ? $parts[0].' '.end($parts) : $parts[0];
        $unit = self::UNITS[$row['unit_id']];
        // Claim before submission. Never automatically repeat an ambiguous delivery.
        if (!$this->db->update('notification',['title'=>'Xifra · Sending'],['id'=>$id,'title'=>$row['title']])) return false;
        try {
            $message = XifraMessage::render($unit, $guest, $pax, self::date($row['check_in']), self::date($row['check_out']));
            if ($production) {
                $this->graph->send($message,$payload['booking_origin']);
            } else {
                $logo = (new DataPart($message['logo'], 'hausin.png', 'image/png'))
                    ->setContentId(XifraMessage::LOGO_CID)->asInline();
                $email = (new Email())->from('notifications@myhausin.com')->replyTo('admin@myhausin.com')
                    ->to(self::TO)->subject($message['subject'])->text($message['text'])->html($message['html'])
                    ->addPart($logo);
                ($this->transport ?? new EsmtpTransport('127.0.0.1',1025,false))->send($email);
            }
            $payload['deliveries'][] = ['to'=>self::TO, 'subject'=>$message['subject'], 'body'=>$message['summary'], 'sent_at'=>gmdate(DATE_ATOM)];
            $payload['guest_name'] = $guest;
            $payload['guests'] = $pax;
            $payload['check_in'] = substr($row['check_in'], 0, 10);
            $payload['check_out'] = substr($row['check_out'], 0, 10);
            $this->db->update('notification', [
                'title'=>$production ? 'Xifra · Accepted' : 'Xifra · Sent to Mailpit', 'priority'=>'normal', 'action_label'=>'',
                'message'=>$production ? 'Email accepted by Microsoft' : 'Email sent to Mailpit', 'payload'=>json_encode($payload, JSON_THROW_ON_ERROR),
            ], ['id'=>$id]);
            return true;
        } catch (\Throwable $error) {
            $this->db->update('notification',['title'=>$resend ? $row['title'] : 'Xifra · Check delivery'],['id'=>$id]);
            throw $error;
        }
    }

    private function archive(int $id, string $title, array $payload): void
    {
        $this->db->transactional(function () use ($id,$title,$payload) {
            $this->db->update('notification',['title'=>$title,'payload'=>json_encode($payload,JSON_THROW_ON_ERROR)],['id'=>$id]);
            $now = gmdate('Y-m-d H:i:s');
            $this->db->update('notification_user_state',['read_at'=>$now,'archived_at'=>$now],['notification_id'=>$id]);
        });
    }
}

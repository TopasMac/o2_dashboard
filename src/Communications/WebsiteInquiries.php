<?php
namespace App\Communications;

use App\Service\NotificationStore;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

final class WebsiteInquiries
{
    private readonly ?string $restrictedTo;

    public function __construct(
        private Connection $db,
        #[Autowire('%kernel.environment%')] private string $environment,
        #[Autowire('%env(HAUSIN_WEBSITE_ACCESS)%')] string $access = 'closed',
        private readonly ?NotificationStore $notifications = null,
        #[Autowire('%env(DASHBOARD_NOTIFICATION_ADMIN_USER_ID)%')] private readonly string $recipient = '0',
        #[Autowire('%env(HAUSIN_INQUIRY_NOTIFICATIONS)%')] private readonly string $productionAlerts = '0',
    ) {
        $this->restrictedTo = WebsiteAccess::restriction($environment, $access);
    }

    public function save(array $data, string $ip): int
    {
        $limits = ['id'=>36,'kind'=>10,'language'=>2,'email'=>254,'name'=>100,'phone'=>15,'comments'=>3000];
        if (($data['kind'] ?? '') === 'proposal') {
            $limits += ['location'=>30,'bedrooms'=>6,'status'=>12,'building'=>150];
        }
        if (($data['kind'] ?? '') === 'broker') {
            $limits += ['agency'=>150,'location'=>30,'interest'=>12];
        }
        if (array_diff_key($data,$limits)) {
            return 422;
        }
        foreach ($limits as $field=>$max) {
            $value = $data[$field] ?? '';
            if (!is_string($value) || mb_strlen($value)>$max || str_contains($value,"\0")
                || ($field !== 'comments' && preg_match('/[[:cntrl:]]/',$value))) {
                return 422;
            }
            $data[$field] = trim($value);
        }
        if (!preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/D',$data['id'])
            || !in_array($data['language'],['es','en'],true) || !in_array($data['kind'],['proposal','message','broker'],true)
            || !filter_var($data['email'],FILTER_VALIDATE_EMAIL) || !preg_match('/\S/u',$data['name'])
            || !preg_match('/^(?:[0-9]{7,15})?$/D',$data['phone'])
            || ($data['kind']==='message' && !preg_match('/\S/u',$data['comments']))
            || ($data['kind']==='broker' && (
                $data['phone'] === ''
                || !in_array($data['location'],['Playa del Carmen','Tulum','both','other'],true)
                || !in_array($data['interest'],['partnership','terms'],true)))
            || ($data['kind']==='proposal' && (
                !in_array($data['location'],['Playa del Carmen','Tulum','other'],true)
                || !in_array($data['bedrooms'],['studio','1','2','3','4','5+'],true)
                || !in_array($data['status'],['','operational','pending','other'],true)))) {
            return 422;
        }

        if ($this->restrictedTo === '') {
            return 503;
        }
        if ($this->restrictedTo !== null && strtolower($data['email']) !== $this->restrictedTo) {
            return 403;
        }
        ksort($data);
        $payload = json_encode($data,JSON_THROW_ON_ERROR);
        $id = $data['id'];
        $now = time();
        for ($retry=0; $retry<3; ++$retry) {
            try {
                $status = $this->db->transactional(function () use ($data,$payload,$id,$now,$ip) {
                    $previous = $this->db->fetchOne('SELECT payload FROM website_inquiry WHERE id=?',[$id]);
                    if ($previous !== false) {
                        return $previous === $payload ? 200 : 409;
                    }
                    $this->db->executeStatement('DELETE FROM website_throttle WHERE expires_at <= ?',[$now]);
                    foreach (['ip:'.$ip=>20,'email:'.strtolower($data['email'])=>5] as $source=>$limit) {
                        $bucket = hash('sha256',$this->environment.':'.intdiv($now,3600).':'.$source);
                        if (!$this->db->executeStatement('UPDATE website_throttle SET hits=hits+1 WHERE bucket=? AND hits<?',[$bucket,$limit])) {
                            if ($this->db->fetchOne('SELECT hits FROM website_throttle WHERE bucket=?',[$bucket])) {
                                return 429;
                            }
                            $this->db->insert('website_throttle',['bucket'=>$bucket,'hits'=>1,'expires_at'=>$now+3600]);
                        }
                    }
                    $this->db->insert('website_inquiry',[
                        'id'=>$id,'environment'=>$this->environment,'kind'=>$data['kind'],'language'=>$data['language'],
                        'email'=>$data['email'],'payload'=>$payload,'created_at'=>$now,
                    ]);
                    foreach (['staff','visitor'] as $audience) {
                        $this->db->insert('website_mail',['inquiry_id'=>$id,'audience'=>$audience,'due_at'=>$now]);
                    }
                    return 201;
                });
            } catch (UniqueConstraintViolationException) {
                // A simultaneous first request may have created the bucket or inquiry.
                continue;
            }
            // The submission and both mail jobs must commit before any dashboard work.
            if ($status === 201) {
                $this->notifyAfterCommit($data, $now);
            }
            return $status;
        }
        return 503;
    }

    private function notifyAfterCommit(array $data, int $now): void
    {
        $dev = $this->environment === 'dev';
        if (!$dev && !($this->environment === 'prod' && $this->productionAlerts === '1')) {
            return;
        }
        $recipient = filter_var($dev ? ($this->recipient ?: '1') : $this->recipient,
            FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]);
        try {
            if (!$recipient || !$this->notifications) {
                throw new \RuntimeException('Inquiry notifications are not configured.');
            }
            $this->notifications->notifyInquiry($data, $recipient, $now);
        } catch (\Throwable) {
            // Avoid logging submitted fields, SQL details or exception messages.
            error_log('Website inquiry saved but dashboard notification failed.');
        }
    }
}

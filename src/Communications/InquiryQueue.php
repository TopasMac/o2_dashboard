<?php
namespace App\Communications;

use Doctrine\DBAL\Connection;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

final class InquiryQueue
{
    private readonly ?string $restrictedTo;

    public function __construct(
        private Connection $db,
        #[Autowire('%kernel.environment%')] private string $environment,
        #[Autowire('%env(HAUSIN_WEBSITE_ACCESS)%')] string $access = 'closed',
    ) {
        $this->restrictedTo = WebsiteAccess::restriction($environment, $access);
    }

    public function deliver(callable $send): int
    {
        if ($this->restrictedTo === '') {
            throw new \RuntimeException('Website delivery closed.');
        }
        $filter = $this->restrictedTo === null ? '' : ' AND LOWER(i.email)=?';
        $params = [$this->environment,time()];
        if ($this->restrictedTo !== null) {
            $params[] = $this->restrictedTo;
        }
        $rows = $this->db->fetchAllAssociative('SELECT m.*, i.payload FROM website_mail m
            JOIN website_inquiry i ON i.id=m.inquiry_id
            WHERE i.environment=? AND m.accepted_at IS NULL AND m.due_at<=? AND m.attempts<8'.$filter.'
            ORDER BY m.due_at LIMIT 50',$params);
        $failed = 0;
        foreach ($rows as $row) {
            $key = ['inquiry_id'=>$row['inquiry_id'],'audience'=>$row['audience']];
            $attempt = 1+(int)$row['attempts'];
            $claimed = $this->db->update('website_mail',['attempts'=>$attempt,'due_at'=>time()+300],
                $key+['attempts'=>$row['attempts'],'due_at'=>$row['due_at'],'accepted_at'=>null]);
            if (!$claimed) {
                continue;
            }
            try {
                $send(InquiryMail::compose(json_decode($row['payload'],true,512,JSON_THROW_ON_ERROR),$row['audience']));
            } catch (\Throwable) {
                ++$failed;
                $this->db->update('website_mail',['due_at'=>time()+min(3600,60*2**($attempt-1))],$key+['attempts'=>$attempt]);
                continue;
            }
            $this->db->update('website_mail',['accepted_at'=>time()],$key+['attempts'=>$attempt]);
        }
        return $failed;
    }
}

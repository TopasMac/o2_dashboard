<?php

declare(strict_types=1);

namespace App\Communications;

use Symfony\Component\DependencyInjection\Attribute\When;
use Symfony\Component\HttpClient\HttpClient;
use Symfony\Contracts\HttpClient\HttpClientInterface;

#[When(env: 'prod')]
class XifraGraph
{
    public const TO = 'xifrarecepcion@gmail.com';
    private const CLIENT = 'f97d735e-2fe7-47cc-a5ef-b26c040c6c74';

    public function __construct(
        private readonly string $enabled,
        public readonly string $activation,
        private readonly string $directory,
        private readonly bool $debug,
        private readonly ?HttpClientInterface $http = null,
    ) {}

    public function eligible(?int $origin): bool
    {
        if ($this->debug || $this->enabled !== '1' || !str_starts_with($this->directory, '/')
            || !$origin || $origin > time()) return false;
        $format = 'Y-m-d\TH:i:s\Z';
        $start = \DateTimeImmutable::createFromFormat('!'.$format,$this->activation,new \DateTimeZone('UTC'));
        return $start && $start->format($format) === $this->activation && $origin > $start->getTimestamp();
    }

    protected function token(HttpClientInterface $http): string
    {
        return GraphCertificate::authenticate($http,$this->directory,self::CLIENT);
    }

    public function send(array $message, int $origin): void
    {
        if (!$this->eligible($origin)) throw new \LogicException('Xifra sending disabled.');
        $http = $this->http ?? HttpClient::create(['max_redirects'=>0,'max_duration'=>25]);
        $response = $http->request('POST','https://graph.microsoft.com/v1.0/users/notifications@myhausin.com/sendMail',[
            'auth_bearer'=>$this->token($http),
            'max_redirects'=>0,
            'json'=>[
                'message'=>[
                    'subject'=>$message['subject'],
                    'body'=>['contentType'=>'HTML','content'=>$message['html']],
                    'attachments'=>[[
                        '@odata.type'=>'#microsoft.graph.fileAttachment', 'contentType'=>'image/png',
                        'name'=>'hausin.png', 'contentId'=>XifraMessage::LOGO_CID, 'isInline'=>true,
                        'contentBytes'=>base64_encode($message['logo']),
                    ]],
                    'toRecipients'=>[['emailAddress'=>['address'=>self::TO]]],
                    'replyTo'=>[['emailAddress'=>['address'=>'admin@myhausin.com']]],
                ],
                'saveToSentItems'=>true,
            ],
        ]);
        if ($response->getStatusCode() !== 202) throw new \RuntimeException('Graph did not accept Xifra mail.');
    }
}

<?php

namespace App\Security;

use App\Entity\User;
use App\Repository\UserRepository;
use Lexik\Bundle\JWTAuthenticationBundle\Event\AuthenticationSuccessEvent;
use Lexik\Bundle\JWTAuthenticationBundle\Event\JWTDecodedEvent;
use Lexik\Bundle\JWTAuthenticationBundle\Events;
use Lexik\Bundle\JWTAuthenticationBundle\Services\JWTTokenManagerInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\{Cookie, Request, RequestStack, Response};

final class DeviceLogin
{
    public function __construct(
        private DeviceSessions $sessions,
        private UserRepository $users,
        private JWTTokenManagerInterface $jwt,
        private RequestStack $requests,
        #[Autowire('%kernel.environment%')] private string $environment,
    ) {}

    public function kind(Request $request): ?string
    {
        if (!$request->isMethod('POST') || $request->headers->get('X-Device-Session') !== '1') return null;
        $origin = $request->headers->get('Origin');
        return match ($origin) {
            'https://app.myhausin.com' => 'app',
            'https://dashboard.myhausin.com', 'https://dashboard.owners2.com' => 'desktop',
            'http://localhost:3000' => $this->environment === 'dev' ? 'desktop' : null,
            'http://topass-imac.local:3000' => $this->environment === 'dev' ? 'app' : null,
            default => null,
        };
    }

    private function cookie(): Cookie
    {
        $secure = $this->environment !== 'dev';
        return Cookie::create($secure ? '__Host-o2_device' : 'o2_dev_device')
            ->withSecure($secure)->withHttpOnly(true)->withSameSite(Cookie::SAMESITE_STRICT);
    }

    public function credentials(Request $request): array
    {
        return array_pad(explode('.', (string) $request->cookies->get($this->cookie()->getName()), 2), 2, '');
    }

    public function attach(Response $response, string $id, string $secret): void
    {
        $response->headers->setCookie($this->cookie()->withValue($id.'.'.$secret)->withExpires(time() + 31536000));
        $response->headers->set('Cache-Control', 'no-store, private');
    }

    public function clear(Response $response): void
    {
        $response->headers->setCookie($this->cookie()->withExpires(1));
    }

    #[AsEventListener(event: Events::AUTHENTICATION_SUCCESS)]
    public function login(AuthenticationSuccessEvent $event): void
    {
        $request = $this->requests->getCurrentRequest();
        $user = $event->getUser();
        if (!$request || !$user instanceof User || !($kind = $this->kind($request))) return;
        $code = $request->getPayload()->getString('enrollment');
        $agent = $request->headers->get('User-Agent', '');
        $label = match (true) {
            str_contains($agent, 'iPhone') => 'iPhone',
            str_contains($agent, 'Android') => 'Android',
            str_contains($agent, 'iPad') => 'iPad',
            str_contains($agent, 'Macintosh') => 'Mac',
            str_contains($agent, 'Windows') => 'Windows',
            default => 'Browser',
        };
        $secret = bin2hex(random_bytes(32));
        $id = $this->sessions->issue($user, $kind, $code, $label, time(), $secret);
        [$old, $key] = $this->credentials($request);
        if ($old && $this->sessions->identify($old, $key, $kind)) {
            $this->sessions->revoke($old);
            $this->clear($event->getResponse());
        }
        if (!$id) return;
        $this->attach($event->getResponse(), $id, $secret);
        $event->setData(array_replace($event->getData(), [
            'token' => $this->jwt->createFromPayload($user, ['sid' => $id]),
            'deviceSession' => $id,
        ]));
    }

    #[AsEventListener(event: Events::JWT_DECODED)]
    public function validate(JWTDecodedEvent $event): void
    {
        $payload = $event->getPayload();
        if (!isset($payload['sid'])) return;
        $user = $this->users->findOneBy(['email' => $payload[$this->jwt->getUserIdClaim()] ?? '']);
        if (!$user || !$this->sessions->valid($payload['sid'], $user, time())) $event->markAsInvalid();
    }
}

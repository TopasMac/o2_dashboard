<?php

declare(strict_types=1);

namespace App\Service\Storage;

use App\Controller\Api\PropertyPhotosController;
use App\Service\PropertyConfiguration\LocalConfiguration;
use Doctrine\DBAL\Connection;
use Symfony\Component\DependencyInjection\Attribute\{Autowire, When};
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\{Request, RequestStack};
use Symfony\Component\HttpKernel\Event\ControllerEvent;
use Symfony\Component\HttpKernel\Exception\{AccessDeniedHttpException, NotFoundHttpException, ServiceUnavailableHttpException};

#[When(env: 'dev')]
final class DevelopmentPreviews
{
    public function __construct(
        private readonly Connection $db,
        private readonly LocalConfiguration $local,
        private readonly RequestStack $requests,
        #[Autowire('%kernel.project_dir%/var/private/property-photos')] private readonly string $directory,
        #[Autowire('%env(default::HAUSIN_LOCAL_PHOTO_PREVIEWS)%')] private readonly ?string $flag = null,
    ) {}

    public function enabled(): bool
    {
        return $this->flag === '1';
    }

    private function check(Request $request): void
    {
        $loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
        if (!$this->enabled() || !in_array($request->server->get('REMOTE_ADDR'), $loopback, true)
            || !in_array($request->getHost(), ['localhost','127.0.0.1','[::1]'], true)
            || is_file($this->directory.'/development-s3.enabled')) {
            throw new AccessDeniedHttpException();
        }
        foreach (explode(',', $request->headers->get('X-Forwarded-For', '')) as $address) {
            if ($address !== '' && !in_array(trim($address), $loopback, true)) throw new AccessDeniedHttpException();
        }
        $this->local->checkTarget();
    }

    // Intercept before controller argument resolution. The admin attribute still applies.
    #[AsEventListener]
    public function onController(ControllerEvent $event): void
    {
        $controller = $event->getController();
        if (!$this->enabled() || !is_array($controller) || !$controller[0] instanceof PropertyPhotosController) return;
        $action = $controller[1];
        if (in_array($action, ['owners','rooms','drafts','guideProgress','listingDraft','condoProgress'], true)) return;
        $request = $event->getRequest();
        if (!$request->isMethod('GET') || !in_array($action, ['index','workspace','warnings','tableSummary','condoTableSummary','image'], true)) {
            throw new AccessDeniedHttpException('Development photo previews are read-only.');
        }
        $this->check($request);
        if ($action !== 'image') $request->attributes->set('_local_photo_projection', true);
    }

    public function workspace(): ?MysqlWorkspace
    {
        $request = $this->requests->getCurrentRequest();
        if (!$this->enabled() || !$request?->attributes->get('_local_photo_projection')) return null;
        $this->check($request);
        $owner = $request->attributes->getInt('owner');
        $type = $request->attributes->get('type', 'unit');
        // Never allow DashboardMedia to fall back to DevelopmentSession.
        return new MysqlWorkspace($this->db, new class implements PrivateObjects {
            public function read(string $key, string $checksum): string { throw new AccessDeniedHttpException(); }
            public function put(string $key, string $bytes): void { throw new AccessDeniedHttpException(); }
            public function remove(string $key, string $checksum): void { throw new AccessDeniedHttpException(); }
        }, $owner ? [$type, $owner] : null);
    }

    public function preview(string $type, int $owner, string $id, string $variant): array
    {
        $this->check($this->requests->getCurrentRequest() ?? throw new AccessDeniedHttpException());
        $column = match ($type) {
            'unit' => 'unit_id', 'condo' => 'condo_id', default => throw new NotFoundHttpException(),
        };
        if (!in_array($variant, ['preview','thumbnail'], true) || !preg_match('/\A[a-f0-9]{32}\z/', $id)) {
            throw new NotFoundHttpException();
        }
        $row = $this->db->fetchAssociative("SELECT a.generation,v.object_key,v.checksum FROM media_asset a
            JOIN media_variant v ON v.asset_id=a.id WHERE a.$column=? AND a.id=? AND v.variant=?
            AND a.state IN ('ready','archived')", [$owner, $id, $variant]);
        if (!$row || $row['object_key'] !== $id.'-'.$row['generation'].'-'.$variant
            || !preg_match('/\A[a-f0-9]{32}\z/', $row['generation'])
            || !preg_match('/\A[a-f0-9]{64}\z/', $row['checksum'])) throw new NotFoundHttpException();
        try {
            $url = PreviewSigner::open($this->directory.'/preview-session.json')->url($row['object_key']);
        } catch (\Throwable) {
            throw new ServiceUnavailableHttpException(null, 'Private preview session unavailable.');
        }
        return ['url'=>$url, 'sha256'=>$row['checksum']];
    }
}

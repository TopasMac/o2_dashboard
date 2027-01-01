<?php

namespace App\Controller\Api;

use App\Entity\Condo;
use App\Service\Storage\ProductionStorage;
use App\Service\Storage\DevelopmentPreviews;
use Symfony\Component\DependencyInjection\Attribute\AutowireServiceClosure;
use App\Service\PropertyPhotos\PropertyWarnings;
use App\Service\PropertyPhotos\CondoAmenities;
use App\Service\PropertyPhotos\CondoMap;
use App\Service\Storage\PrivateFiles;
use App\Service\PropertyPhotos\PhotoPackage;
use App\Service\PropertyPhotos\PropertyBackup;
use Symfony\Component\HttpFoundation\StreamedResponse;
use App\Service\PropertyPhotos\CondoSnapshot;
use App\Service\PropertyPhotos\ListingExport;
use App\Service\PropertyPhotos\ListingGuideProgress;
use App\Service\PropertyPhotos\ListingDrafts;
use App\Service\PropertyPhotos\AirbnbPackage;
use App\Entity\Unit;
use App\Service\PropertyPhotos\Gallery;
use App\Service\PropertyPhotos\SharedGallery;
use App\Service\PropertyPhotos\RoomPlan;
use App\Service\PropertyPhotos\UnitPictures;
use App\Service\PropertyPhotos\UnitTableSummary;
use App\Service\PropertyPhotos\CondoTableSummary;
use App\Service\PropertyPhotos\PhotoVariants;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[Route('/api/admin/property-photos', requirements: ['type'=>'unit|condo', 'owner'=>'[1-9][0-9]*', 'id'=>'[0-9a-f]{32}'], condition: "service('property_dashboard').enabled()")]
#[IsGranted('ROLE_ADMIN')]
final class PropertyPhotosController extends AbstractController
{
    private const HEADERS = ['Cache-Control'=>'private, no-store', 'X-Content-Type-Options'=>'nosniff'];

    public function __construct(
        private readonly EntityManagerInterface $em,
        #[AutowireServiceClosure(SharedGallery::class)] private readonly \Closure $shared,
        #[AutowireServiceClosure(Gallery::class)] private readonly \Closure $gallery,
        private readonly ?ProductionStorage $production = null,
        private readonly ?DevelopmentPreviews $previews = null,
    )
    {
    }

    #[Route('', methods: ['GET'])]
    public function owners(): Response
    {
        return $this->json([
            'unit'=>$this->em->createQuery('SELECT u.id, u.unitName AS name, IDENTITY(u.condo) AS condoId FROM '.Unit::class.' u ORDER BY u.unitName')->getArrayResult(),
            'condo'=>$this->em->createQuery('SELECT c.id, c.condoName AS name FROM '.Condo::class.' c ORDER BY c.condoName')->getArrayResult(),
        ], 200, self::HEADERS);
    }

    #[Route('/condo/table-summary', methods: ['GET'])]
    public function condoTableSummary(CondoTableSummary $summary): Response
    {
        return $this->json($summary->read(), 200, self::HEADERS);
    }

    #[Route('/unit/table-summary', methods: ['GET'])]
    public function tableSummary(UnitTableSummary $summary): Response
    {
        return $this->json($summary->read(), 200, self::HEADERS);
    }

    #[Route('/{type}/warnings', methods: ['GET'])]
    public function warnings(string $type, PropertyWarnings $warnings): Response
    {
        return $this->json($warnings->summary($type), 200, self::HEADERS);
    }

    private function checkOwner(string $type, int $owner): string
    {
        $entity = $type === 'unit' ? Unit::class : Condo::class;
        $field = $type === 'unit' ? 'unitName' : 'condoName';
        $exists = $this->em->createQuery('SELECT p.id, p.'.$field.' AS name FROM '.$entity.' p WHERE p.id = :id')
            ->setParameter('id', $owner)->getOneOrNullResult();
        if (!$exists) {
            throw $this->createNotFoundException();
        }
        return $exists['name'] ?? '';
    }

    #[Route('/unit/{owner}/rooms', methods: ['GET', 'PUT'])]
    public function rooms(int $owner, Request $request, RoomPlan $plan, PrivateFiles $files): Response
    {
        $source = $this->em->createQuery('SELECT u.type, u.baths, u.beds, u.bedConfig, u.pax, u.parking, IDENTITY(u.condo) AS condoId FROM '.Unit::class.' u WHERE u.id=:id')
            ->setParameter('id', $owner)->getOneOrNullResult();
        if (!$source) {
            throw $this->createNotFoundException();
        }
        $sourceRevision = hash('sha256', json_encode($source, JSON_THROW_ON_ERROR));
        if ($request->isMethod('PUT')) {
            $input = $request->toArray();
            if (($input['sourceRevision'] ?? null) !== $sourceRevision) {
                throw new \Symfony\Component\HttpKernel\Exception\ConflictHttpException('Unit data changed. Reload before saving.');
            }
            if (!isset($input['layout'])) {
                return $this->json(['error'=>'Save the layout and rooms together.'], 400, self::HEADERS);
            }
            $result = $files->configuration
                ? $files->configuration->saveUnit($files, $plan, $owner, $source, $input)
                : $plan->save($owner, $source, $input);
        } else {
            $result = $plan->read($owner, $source);
        }
        return $this->json($result + ['sourceRevision'=>$sourceRevision], 200, self::HEADERS);
    }

    #[Route('/unit/{owner}/workspace', methods: ['GET', 'PATCH'])]
    public function workspace(int $owner, Request $request, UnitPictures $pictures, PrivateFiles $files): Response
    {
        $unit = $this->em->createQuery('SELECT IDENTITY(u.condo) AS condoId FROM '.Unit::class.' u WHERE u.id=:id')
            ->setParameter('id', $owner)->getOneOrNullResult();
        if (!$unit) {
            throw $this->createNotFoundException();
        }
        $view = $request->isMethod('PATCH')
            ? ($this->shared)()->writeUnit($owner, $unit['condoId'],
                fn () => $pictures->update($owner, $unit['condoId'], $this->getUser()->getId(), $request->toArray()))
            : $pictures->view($owner, $unit['condoId']);

        $amenities = $unit['condoId'] ? CondoAmenities::read($files->db, $unit['condoId'])['amenities'] : [];
        if ($files->previewOnly) $view['previewOnly'] = true;
        $view['condoAmenities'] = $amenities;
        $view['sharedLaundry'] = $amenities['laundryRoom'] ?? false;
        $view['condoParking'] = $amenities['parking'] ?? null;
        $view['condoLocation'] = $unit['condoId'] ? CondoMap::read($files->db, $unit['condoId']) : null;
        return $this->json($view, 200, self::HEADERS);
    }

    private function unitCondo(int $owner): ?int
    {
        return $this->em->createQuery('SELECT IDENTITY(u.condo) FROM '.Unit::class.' u WHERE u.id=:id')
            ->setParameter('id', $owner)->getSingleScalarResult();
    }

    #[Route('/{type}/{owner}/areas', methods: ['PUT'])]
    public function area(string $type, int $owner, Request $request, Gallery $gallery): Response
    {
        $this->checkOwner($type, $owner);
        $input = $request->toArray();
        $save = fn () => $gallery->saveArea($type, $owner, $input);
        if ($type === 'condo') {
            ($this->shared)()->write($owner, $input, $save);
        } else {
            ($this->shared)()->writeUnit($owner, $this->unitCondo($owner), $save);
        }

        return $this->json($gallery->areas($type, $owner), 200, self::HEADERS);
    }

    #[Route('/condo/{owner}/snapshot', defaults: ['type'=>'condo'], methods: ['POST'])]
    public function condoSnapshot(int $owner, Request $request, Gallery $gallery): Response
    {
        $name = $this->checkOwner('condo', $owner);
        return CondoSnapshot::download($gallery, ($this->shared)(), $owner, $name, $request->toArray());
    }

    #[Route('/condo/{owner}/airbnb-progress', defaults: ['type'=>'condo'], methods: ['GET'])]
    public function condoProgress(int $owner): Response
    {
        $this->checkOwner('condo', $owner);
        return $this->json(($this->shared)()->pending($owner), 200, self::HEADERS);
    }

    #[Route('/{type}/{owner}/listing-drafts', methods: ['GET', 'PATCH'])]
    public function drafts(string $type, int $owner, Request $request, ListingDrafts $drafts): Response
    {
        $this->checkOwner($type, $owner);
        $unit = $type === 'unit' ? $owner : null;
        $condo = $unit ? $this->em->createQuery('SELECT IDENTITY(u.condo) FROM '.Unit::class.' u WHERE u.id=:id')
            ->setParameter('id', $owner)->getSingleScalarResult() : $owner;
        $condo = $condo ? (int) $condo : null;
        // Drafts are JSON maps. Framework normalization turns empty objects into lists.
        if ($request->isMethod('GET')) {
            return new JsonResponse((object) $drafts->read($unit, $condo), 200, self::HEADERS);
        }

        // Convert only the two maps consumed by save(). Request::toArray() would
        // also flatten nested objects, permanently changing the stored payload.
        try {
            $body = json_decode($request->getContent(), false, 512, JSON_THROW_ON_ERROR);
        } catch (\JsonException $error) {
            throw new BadRequestHttpException('Invalid listing draft JSON.', $error);
        }
        if (!is_object($body) || !is_object($body->value ?? null)) {
            throw new BadRequestHttpException('Expected a listing draft object.');
        }
        $input = (array) $body;
        $input['value'] = (array) $body->value;
        return new JsonResponse(['revision'=>$drafts->save($unit, $condo, $input)], 200, self::HEADERS);
    }

    #[Route('/unit/{owner}/guide-progress', methods: ['GET', 'PATCH'])]
    public function guideProgress(int $owner, Request $request, ListingGuideProgress $progress): Response
    {
        $unit = $this->em->createQuery('SELECT CASE WHEN LENGTH(TRIM(u.commonAreaCode)) > 0 THEN 1 ELSE 0 END AS hasCode FROM '.Unit::class.' u WHERE u.id=:id')
            ->setParameter('id', $owner)->getOneOrNullResult();
        if (!$unit) throw $this->createNotFoundException();
        $checks = $request->isMethod('GET') ? $progress->read($owner) : $progress->update($owner, $request->toArray());
        return $this->json(['checks' => $checks === null ? null : (object) $checks, 'hasCommonAreaCode'=>(bool) $unit['hasCode']], 200, self::HEADERS);
    }

    #[Route('/unit/{owner}/export', methods: ['POST'])]
    public function export(int $owner, Request $request, UnitPictures $pictures, ListingExport $export, ListingGuideProgress $progress): Response
    {
        $unit = $this->em->createQuery('SELECT u.unitName, u.unitNumber, CASE WHEN LENGTH(TRIM(u.commonAreaCode)) > 0 THEN 1 ELSE 0 END AS hasCommonAreaCode, IDENTITY(u.condo) AS condoId FROM '.Unit::class.' u WHERE u.id=:id')
            ->setParameter('id', $owner)->getOneOrNullResult();
        if (!$unit) {
            throw $this->createNotFoundException();
        }
        $input = $request->toArray();
        $checks = in_array($input['format'] ?? '', ['pending', 'guide'], true) ? $progress->read($owner) : null;
        $view = ['unitId'=>$owner] + $pictures->view($owner, $unit['condoId']);
        if (($input['format'] ?? '') === 'brief') {
            $view['unitName'] = $unit['unitName'];
            $view['unitNumber'] = $unit['unitNumber'];
            $view['hasCommonAreaCode'] = (bool) $unit['hasCommonAreaCode'];
        }
        return $export->download($view, $input, $checks ?? []);
    }

    #[Route('/unit/{owner}/listing-draft', methods: ['POST'])]
    public function listingDraft(int $owner, Request $request): Response
    {
        $file = $request->files->get('package');
        if (!$file instanceof \Symfony\Component\HttpFoundation\File\UploadedFile || !$file->isValid() || $file->getSize() > 110000) {
            throw new \Symfony\Component\HttpKernel\Exception\BadRequestHttpException('Choose a listing ZIP.');
        }
        return $this->json(AirbnbPackage::draft($file->getPathname(), $owner), 200, self::HEADERS);
    }

    #[Route('/{type}/{owner}', methods: ['GET'])]
    public function index(string $type, int $owner, Gallery $gallery, PrivateFiles $files): Response
    {
        $this->checkOwner($type, $owner);

        $view = $type === 'condo' ? ($this->shared)()->read($owner)
            : ['areas'=>$gallery->areas($type, $owner), 'active'=>$gallery->photos($type, $owner), 'archive'=>$gallery->photos($type, $owner, true)];
        if ($files->previewOnly) $view['previewOnly'] = true;
        return $this->json($view, 200, self::HEADERS);
    }

    #[Route('/{type}/{owner}', methods: ['POST'])]
    public function upload(string $type, int $owner, Request $request, Gallery $gallery): Response
    {
        $this->checkOwner($type, $owner);
        if (!in_array($request->headers->get('Content-Type'), ['image/png','image/jpeg','image/webp'], true)) {
            return $this->json(['error'=>'Choose a JPEG, PNG or WebP.'], 415, self::HEADERS);
        }
        $bytes = stream_get_contents($request->getContent(true), PhotoVariants::MAX_BYTES + 1);
        $room = $request->query->get('roomId');
        if ($room !== null && ctype_digit($room)) {
            $room = (int) $room;
        }
        $upload = fn () => $gallery->upload($type, $owner, $this->getUser()->getId(), $bytes, $room,
            rawurldecode($request->headers->get('X-Upload-Filename', '')), $request->query->get('area'));

        if ($type === 'condo') {
            $result = ($this->shared)()->write($owner, ['revision'=>$request->query->get('revision')],
                fn () => ['id'=>$upload(), 'revision'=>($this->shared)()->read($owner)['revision']]);
            return $this->json($result, 200, self::HEADERS);
        }
        return $this->json(['id'=>$upload()], 200, self::HEADERS);
    }

    #[Route('/condo/{owner}', defaults: ['type'=>'condo'], methods: ['PATCH'])]
    public function changeShared(int $owner, Request $request, Gallery $gallery, PrivateFiles $files): Response
    {
        $this->checkOwner('condo', $owner);
        $input = $request->toArray();
        ($this->shared)()->write($owner, $input, fn () => $gallery->changeShared($owner, $this->getUser()->getId(), $input));

        return $this->index('condo', $owner, $gallery, $files);
    }

    #[Route('/{type}/{owner}/{id}', methods: ['PATCH'])]
    public function change(string $type, int $owner, string $id, Request $request, Gallery $gallery): Response
    {
        $this->checkOwner($type, $owner);
        $input = $request->toArray();
        $save = fn () => $gallery->change($type, $owner, $this->getUser()->getId(), $id, $input);
        if ($type === 'condo') {
            ($this->shared)()->write($owner, $input, $save);
        } else {
            ($this->shared)()->writeUnit($owner, $this->unitCondo($owner), $save);
        }

        return new Response(null, 204, self::HEADERS);
    }

    #[Route('/{type}/{owner}/backup', methods: ['POST'])]
    public function fullBackup(string $type, int $owner, Request $request, PropertyBackup $backup): Response
    {
        $name = $this->checkOwner($type, $owner);
        $file = $backup->download($type, $owner, $type === 'unit' ? $this->unitCondo($owner) : null, $name, $request->toArray());
        return new StreamedResponse(static function () use ($file) {
            try { fpassthru($file); } finally { fclose($file); }
        }, 200, self::HEADERS + ['Content-Type'=>'application/zip', 'Content-Disposition'=>"attachment; filename=HausIn-$type-$owner-backup.zip"]);
    }

    #[Route('/{type}/{owner}/restore', methods: ['POST'])]
    public function restoreBackup(string $type, int $owner, Request $request, PropertyBackup $backup): Response
    {
        $this->checkOwner($type, $owner);
        return new JsonResponse($backup->upload($request->getContent(true), $type, $owner,
            $type === 'unit' ? $this->unitCondo($owner) : null, $this->getUser()->getId()), 200, self::HEADERS);
    }

    #[Route('/{type}/{owner}/import', methods: ['POST'])]
    public function importPhotos(string $type, int $owner, Request $request, PhotoPackage $package): Response
    {
        $name = $this->checkOwner($type, $owner);
        $condoId = $type === 'unit' ? $this->unitCondo($owner) : null;
        $result = $package->process($request->getContent(true), $owner, $name, $this->getUser()->getId(), $type, ($this->shared)(), $condoId);

        return $this->json($result, 200, self::HEADERS);
    }

    #[Route('/{type}/{owner}/{id}/{variant}', requirements: ['variant'=>'thumbnail|preview|original|enhanced'], methods: ['GET'])]
    public function image(string $type, int $owner, string $id, string $variant): Response
    {
        $name = $this->checkOwner($type, $owner);
        if ($this->previews?->enabled()) {
            return new JsonResponse($this->previews->preview($type, $owner, $id, $variant), 200,
                self::HEADERS + ['X-Local-Preview'=>'signed', 'Referrer-Policy'=>'no-referrer']);
        }
        if ($this->production && in_array($variant,['thumbnail','preview'],true)) {
            try {
                $image = $this->production->photos()->preview($type,$owner,$id,$variant);
            } catch (\Symfony\Component\HttpKernel\Exception\NotFoundHttpException $e) {
                throw $e;
            } catch (\Throwable) {
                throw new \Symfony\Component\HttpKernel\Exception\ServiceUnavailableHttpException(null,'Private image unavailable.');
            }
            return new Response($image['bytes'],200,self::HEADERS + ['Content-Type'=>$image['mime']]);
        }
        $gallery = ($this->gallery)();
        $image = $gallery->read($type, $owner, $id, $variant);
        $headers = self::HEADERS + ['Content-Type'=>$image['mime']];
        if (in_array($variant, ['original','enhanced'], true)) {
            $filename = $gallery->downloadName($type, $owner, $name, $id, $image['mime']);
            if ($variant === 'enhanced') {
                $filename = str_replace('.', '_enhanced.', $filename);
            }
            $headers['Content-Disposition'] = 'attachment; filename="'.$filename.'"';
        }

        return new Response($image['bytes'], 200, $headers);
    }
}

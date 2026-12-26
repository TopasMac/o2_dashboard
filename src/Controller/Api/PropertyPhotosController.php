<?php

namespace App\Controller\Api;

use App\Entity\Condo;
use App\Entity\Unit;
use App\Service\PropertyPhotos\Gallery;
use App\Service\PropertyPhotos\RoomPlan;
use App\Service\PropertyPhotos\UnitPictures;
use App\Service\PropertyPhotos\PhotoVariants;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[Route('/api/admin/property-photos', requirements: ['type'=>'unit|condo', 'owner'=>'[1-9][0-9]*', 'id'=>'[0-9a-f]{32}'], env: 'dev')]
#[IsGranted('ROLE_ADMIN')]
final class PropertyPhotosController extends AbstractController
{
    private const HEADERS = ['Cache-Control'=>'private, no-store', 'X-Content-Type-Options'=>'nosniff'];

    public function __construct(private readonly EntityManagerInterface $em)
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

    private function checkOwner(string $type, int $owner): void
    {
        $entity = $type === 'unit' ? Unit::class : Condo::class;
        $exists = $this->em->createQuery('SELECT p.id FROM '.$entity.' p WHERE p.id = :id')
            ->setParameter('id', $owner)->getOneOrNullResult();
        if (!$exists) {
            throw $this->createNotFoundException();
        }
    }

    #[Route('/unit/{owner}/rooms', methods: ['GET', 'PUT'])]
    public function rooms(int $owner, Request $request, RoomPlan $plan): Response
    {
        $source = $this->em->createQuery('SELECT u.type, u.baths, u.beds, u.bedConfig, u.pax FROM '.Unit::class.' u WHERE u.id=:id')
            ->setParameter('id', $owner)->getOneOrNullResult();
        if (!$source) {
            throw $this->createNotFoundException();
        }
        $result = $request->isMethod('PUT')
            ? $plan->save($owner, $source, $request->toArray())
            : $plan->read($owner, $source);

        return $this->json($result, 200, self::HEADERS);
    }

    #[Route('/unit/{owner}/workspace', methods: ['GET', 'PATCH'])]
    public function workspace(int $owner, Request $request, UnitPictures $pictures): Response
    {
        $unit = $this->em->createQuery('SELECT IDENTITY(u.condo) AS condoId FROM '.Unit::class.' u WHERE u.id=:id')
            ->setParameter('id', $owner)->getOneOrNullResult();
        if (!$unit) {
            throw $this->createNotFoundException();
        }
        $view = $request->isMethod('PATCH')
            ? $pictures->update($owner, $unit['condoId'], $this->getUser()->getId(), $request->toArray())
            : $pictures->view($owner, $unit['condoId']);

        return $this->json($view, 200, self::HEADERS);
    }

    #[Route('/{type}/{owner}', methods: ['GET'])]
    public function index(string $type, int $owner, Gallery $gallery): Response
    {
        $this->checkOwner($type, $owner);

        return $this->json(['active'=>$gallery->photos($type, $owner), 'archive'=>$gallery->photos($type, $owner, true)], 200, self::HEADERS);
    }

    #[Route('/{type}/{owner}', methods: ['POST'])]
    public function upload(string $type, int $owner, Request $request, Gallery $gallery): Response
    {
        $this->checkOwner($type, $owner);
        if (!in_array($request->headers->get('Content-Type'), ['image/png','image/jpeg','image/webp'], true)) {
            return $this->json(['error'=>'Choose a JPEG, PNG or WebP.'], 415, self::HEADERS);
        }
        $bytes = stream_get_contents($request->getContent(true), PhotoVariants::MAX_BYTES + 1);
        $id = $gallery->upload($type, $owner, $this->getUser()->getId(), $bytes);

        return $this->json(['id'=>$id], 200, self::HEADERS);
    }

    #[Route('/{type}/{owner}/{id}', methods: ['PATCH'])]
    public function change(string $type, int $owner, string $id, Request $request, Gallery $gallery): Response
    {
        $this->checkOwner($type, $owner);
        $gallery->change($type, $owner, $this->getUser()->getId(), $id, $request->toArray());

        return new Response(null, 204, self::HEADERS);
    }

    #[Route('/{type}/{owner}/{id}/{variant}', requirements: ['variant'=>'thumbnail|preview|original'], methods: ['GET'])]
    public function image(string $type, int $owner, string $id, string $variant, Gallery $gallery): Response
    {
        $this->checkOwner($type, $owner);
        $image = $gallery->read($type, $owner, $id, $variant);
        $headers = self::HEADERS + ['Content-Type'=>$image['mime']];
        if ($variant === 'original') {
            $headers['Content-Disposition'] = 'attachment; filename="'.$id.'.'.substr($image['mime'], 6).'"';
        }

        return new Response($image['bytes'], 200, $headers);
    }
}

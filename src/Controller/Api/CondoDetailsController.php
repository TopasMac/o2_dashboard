<?php

namespace App\Controller\Api;

use App\Entity\Condo;
use App\Entity\CondoContact;
use App\Entity\Unit;
use App\Service\PropertyPhotos\CondoAmenities;
use App\Service\PropertyPhotos\CondoMap;
use App\Service\Storage\PrivateFiles;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted('ROLE_ADMIN')]
final class CondoDetailsController extends AbstractController
{
    #[Route('/api/admin/condo-details/{id}/map', name: 'api_condo_admin_map', requirements: ['id'=>'[1-9][0-9]*'], methods: ['POST','PUT'], condition: "service('property_dashboard').enabled()")]
    public function map(int $id, EntityManagerInterface $em, CondoMap $map, Request $request, PrivateFiles $files): Response
    {
        $condo = $em->createQuery('SELECT c.googleMaps FROM '.Condo::class.' c WHERE c.id=:id')
            ->setParameter('id', $id)->getOneOrNullResult();
        if (!$condo) {
            throw $this->createNotFoundException();
        }
        if ($request->isMethod('PUT')) {
            $input = $request->toArray();
            if ($files->configuration) {
                return $this->json($files->configuration->saveCondo($files, $id, $input, true), 200, ['Cache-Control'=>'private, no-store']);
            }
            unset($input['revision']);
            $location = CondoMap::save($files->db, $id, $input);
            return $this->json(compact('location'), 200, ['Cache-Control'=>'private, no-store']);
        }
        return $this->json(['pin'=>$map->pin($condo['googleMaps'])], 200, ['Cache-Control'=>'private, no-store']);
    }

    #[Route('/api/admin/condo-details/{id}', name: 'api_condo_admin_details', requirements: ['id'=>'[1-9][0-9]*'], methods: ['GET','PUT'], condition: "service('property_dashboard').enabled()")]
    public function details(int $id, Request $request, EntityManagerInterface $em, PrivateFiles $files): Response
    {
        $headers = ['Cache-Control'=>'private, no-store'];
        $condo = $em->createQuery('SELECT c.id, c.condoName, c.city, c.doorCode, c.googleMaps, c.notes,
            c.hoaBank, c.hoaAccountName, c.hoaAccountNr, c.hoaDueDay, c.hoaEmail
            FROM '.Condo::class.' c WHERE c.id=:id')->setParameter('id', $id)->getOneOrNullResult();
        if (!$condo) {
            throw $this->createNotFoundException();
        }
        if ($request->isMethod('PUT')) {
            $profile = $files->configuration
                ? $files->configuration->saveCondo($files, $id, $request->toArray(), false)
                : CondoAmenities::save($files->db, $id, $request->toArray());
            return $this->json($profile, 200, $headers);
        }
        $units = $em->createQuery('SELECT u.id, u.unitName, u.unitNumber, u.unitFloor, u.pax FROM '.Unit::class.' u
            WHERE IDENTITY(u.condo)=:id AND LOWER(u.status)=:active AND u.dateEnded IS NULL ORDER BY u.unitName')
            ->setParameter('id', $id)->setParameter('active', 'active')->getArrayResult();
        $contacts = $em->createQuery('SELECT p.id, p.department, p.name, p.phone, p.email, p.notes
            FROM '.CondoContact::class.' p WHERE IDENTITY(p.condo)=:id ORDER BY p.department, p.name')
            ->setParameter('id', $id)->getArrayResult();

        $location = CondoMap::read($files->db, $id);
        return $this->json(compact('location', 'condo', 'units', 'contacts') + CondoAmenities::read($files->db, $id), 200, $headers);
    }
}

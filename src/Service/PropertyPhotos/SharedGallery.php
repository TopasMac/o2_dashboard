<?php

namespace App\Service\PropertyPhotos;

use App\Entity\Unit;
use App\Service\Storage\PrivateFiles;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final class SharedGallery
{
    public function __construct(
        private readonly PrivateFiles $files,
        private readonly Gallery $gallery,
        private readonly UnitPictures $pictures,
        private readonly EntityManagerInterface $em,
    ) {}

    public function read(int $owner): array
    {
        return $this->files->db->transactional(fn () => $this->snapshot($owner));
    }

    public function write(int $owner, array $input, callable $operation): mixed
    {
        return $this->files->write(function () use ($owner, $input, $operation) {
            // Serialize local writers before checking the state seen at confirmation.
            $this->files->db->executeStatement('UPDATE photos SET position=position WHERE 0');
            if (($input['revision'] ?? null) !== $this->snapshot($owner)['revision']) {
                throw new ConflictHttpException('Shared gallery changed. Reload before saving.');
            }
            return $operation();
        });
    }

    private function snapshot(int $owner): array
    {
        $db = $this->files->db;
        $view = CondoAmenities::brief($db, $owner) + [
            'areas'=>$this->gallery->areas('condo', $owner),
            'active'=>$this->gallery->photos('condo', $owner),
            'archive'=>$this->gallery->photos('condo', $owner, true),
            'linkedUnits'=>[], 'usage'=>[],
        ];
        $units = $this->em->createQuery('SELECT u.id, u.unitName AS name FROM '.Unit::class.'
            u WHERE IDENTITY(u.condo) = :owner ORDER BY u.unitName, u.id')
            ->setParameter('owner', $owner)->getArrayResult();
        $versions = [];
        foreach ($units as $unit) {
            $id = (int)$unit['id'];
            $view['linkedUnits'][$id] = $unit['name'];
            if (!$view['active']) continue;
            // Include implicit covers using the same fallback rules as Unit Details.
            $channels = $this->pictures->view($id, $owner)['channels'];
            foreach ($view['active'] as $photo) {
                foreach ($channels as $channel=>$state) {
                    if ($state['main'] === $photo['id']) {
                        $view['usage'][$photo['id']][$id][$channel] = 'cover';
                    }
                }
            }
        }
        // Include dormant selections too. A delete also clears archived and detached references.
        foreach ($db->fetchAllAssociative("SELECT c.* FROM picture_channels c JOIN photos p ON p.id=c.file_id
            WHERE p.owner_type='condo' AND p.owner_id=? ORDER BY c.file_id,c.unit_id,c.channel", [$owner]) as $row) {
            $view['usage'][$row['file_id']][$row['unit_id']][$row['channel']] ??= $row['main'] ? 'saved cover' : 'selected';
            $versions[] = $row;
        }
        $lastEvent = $db->fetchOne("SELECT MAX(e.rowid) FROM file_events e JOIN photos f ON f.id=e.file_id
            WHERE f.owner_type='condo' AND f.owner_id=?", [$owner]);
        $view['revision'] = hash('sha256', json_encode([$view, $versions, $lastEvent], JSON_THROW_ON_ERROR));
        return $view;
    }
}

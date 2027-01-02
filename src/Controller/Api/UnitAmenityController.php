<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Service\PropertyConfiguration\ConfigurationStore;
use App\Service\UnitAmenityRule;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\Routing\Annotation\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted('ROLE_ADMIN')]
#[Route('/api/admin/unit-amenities')]
final class UnitAmenityController extends AbstractController
{
    // The shared rules belong to these catalog IDs even when item names change.
    // Retain the historical database links unchanged for a possible code rollback.
    private const MEMBERSHIP = [103=>1, 104=>1, 141=>2, 142=>2];
    private const GROUPS = [
        1=>['en'=>'Blackout window coverings', 'es'=>'Cortinas o persianas blackout', 'rooms'=>['bedroom','studio','living']],
        2=>['en'=>'Living room seating', 'es'=>'Asientos de sala', 'rooms'=>['living']],
    ];

    #[Route('', methods: ['GET'])]
    public function catalog(Connection $db): JsonResponse
    {
        $rows = $db->fetchAllAssociative('SELECT * FROM unit_amenity_catalog ORDER BY en');
        foreach ($rows as $index=>$row) {
            $rows[$index]['active'] = (bool)$row['active'];
            $rows[$index]['settings'] = $row['settings'] ? json_decode($row['settings'], true, 512, JSON_THROW_ON_ERROR) : null;
            $rows[$index]['group_id'] = $row['kind'] === 'item' ? self::MEMBERSHIP[$row['id']] ?? null : null;
        }
        foreach (self::GROUPS as $id=>$group) {
            $rows[] = ['id'=>$id, 'kind'=>'group', 'en'=>$group['en'], 'es'=>$group['es'], 'active'=>true,
                'settings'=>['classification'=>'essential', 'basis'=>'room', 'qty'=>1, 'types'=>[], 'rooms'=>$group['rooms']]];
        }
        return new JsonResponse([
            'rows'=>$rows, 'rooms'=>UnitAmenityRule::ROOMS, 'beds'=>ConfigurationStore::BED_TYPES,
            'types'=>UnitAmenityRule::types(),
            'units'=>$db->fetchAllAssociative('SELECT id,unit_name AS name FROM unit ORDER BY unit_name'),
        ]);
    }

    #[Route('/layout/{id<\d+>}', methods: ['GET'])]
    public function layout(int $id, ConfigurationStore $store): JsonResponse
    {
        $view = $store->unit($id);
        if (!$view) {
            return new JsonResponse(['state'=>'missing']);
        }
        $n = $view['layout']['bedroom'];
        return new JsonResponse([
            'state'=>$view['state'], 'pax'=>$view['layout']['pax'],
            'type'=>$n === null ? null : ((int)$n === 0 ? 'Studio' : "$n Bdr"),
            'rooms'=>array_keys($view['rooms']), 'beds'=>$view['beds'],
            'layout'=>$view['layout'],
        ]);
    }

    #[Route('', methods: ['POST'])]
    #[Route('/{id<\d+>}', methods: ['PUT'])]
    public function save(Connection $db, Request $request, ?int $id = null): JsonResponse
    {
        $input = $request->toArray();
        $table = 'unit_amenity_catalog';
        $kind = $input['kind'] ?? null;
        if (!in_array($kind, ['category','item'], true) || !is_bool($input['active'] ?? null)) {
            return new JsonResponse(['error'=>'Check item type and status.'], 400);
        }
        $values = ['active'=>(int)$input['active']];
        $values['kind'] = $kind;
        foreach (['en','es'] as $field) {
            $name = is_string($input[$field] ?? null) ? trim($input[$field]) : '';
            if ($name === '' || mb_strlen($name) > 120) {
                return new JsonResponse(['error'=>'Enter both names, up to 120 characters each.'], 400);
            }
            $values[$field] = $name;
        }
        if ($kind !== 'item' && isset($input['group_id'])) {
            return new JsonResponse(['error'=>'Only items can join an alternative group.'], 400);
        }
        if ($kind === 'item') {
            if (!is_int($input['category_id'] ?? null)) {
                return new JsonResponse(['error'=>'Choose a category and minimum.'], 400);
            }
            $values['category_id'] = $input['category_id'];
            if ($id === null || array_key_exists('procurement', $input)) {
                $values['procurement'] = $input['procurement'] ?? 'on_request';
                if (!in_array($values['procurement'], ['standard', 'on_request'], true)) {
                    return new JsonResponse(['error'=>'Select a procurement type.'], 400);
                }
            }
            if (array_key_exists('group_id', $input) && $input['group_id'] !== (self::MEMBERSHIP[$id] ?? null)) {
                return new JsonResponse(['error'=>'Alternative group membership is fixed.'], 400);
            }
            if (!is_array($input['settings'] ?? null)) {
                return new JsonResponse(['error'=>'Choose a minimum.'], 400);
            }
            try {
                $values['settings'] = json_encode(UnitAmenityRule::validate($input['settings']), JSON_THROW_ON_ERROR);
            } catch (BadRequestHttpException $error) {
                return new JsonResponse(['error'=>$error->getMessage()], 400);
            }
        }

        try {
            return $db->transactional(function () use ($db, $values, $id, $input, $kind, $table) {
                $lock = $db->getDatabasePlatform() instanceof \Doctrine\DBAL\Platforms\SqlitePlatform ? '' : ' FOR UPDATE';
                if ($kind === 'item') {
                    $category = $db->fetchAssociative("SELECT active FROM unit_amenity_catalog
                        WHERE id=? AND kind='category'".$lock, [$values['category_id']]);
                    if (!$category || (!$category['active'] && $values['active'])) {
                        return new JsonResponse(['error'=>'Select an active category.'], 400);
                    }
                } elseif ($id !== null && !$values['active']) {
                    $db->fetchOne("SELECT id FROM $table WHERE id=?".$lock, [$id]);
                    if ($db->fetchOne("SELECT id FROM unit_amenity_catalog WHERE category_id=? AND active=1 LIMIT 1".$lock, [$id])) {
                        return new JsonResponse(['error'=>'Reassign or archive active items first.'], 400);
                    }
                }
                if ($id === null) {
                    $db->insert($table, $values + ['revision'=>1]);
                    return new JsonResponse(['id'=>(int)$db->lastInsertId()], 201);
                }
                $revision = $input['revision'] ?? null;
                if (!is_int($revision) || !$db->update($table, $values + ['revision'=>$revision+1],
                    compact('id','kind','revision'))) {
                    return new JsonResponse(['error'=>'This record changed. Reload before editing again.'], 409);
                }
                return new JsonResponse(['id'=>$id]);
            });
        } catch (UniqueConstraintViolationException) {
            return new JsonResponse(['error'=>'That English or Spanish name is already in use. Check archived entries too.'], 409);
        }
    }
}

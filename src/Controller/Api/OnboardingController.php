<?php

declare(strict_types=1);

namespace App\Controller\Api;

use App\Service\PropertyConfiguration\ConfigurationStore;
use App\Service\UnitAmenityPurchases;
use Doctrine\DBAL\Connection;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\Routing\Annotation\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted('ROLE_ADMIN')]
#[Route('/api/admin/onboarding')]
final class OnboardingController extends AbstractController
{
    #[Route('', methods: ['GET'])]
    public function index(Connection $db): JsonResponse
    {
        $rows = $db->fetchAllAssociative('SELECT id, name, layout, beds, pillow_sizes, revision, simulation_language,
            client_name, email, phone, updated_at, pdf_revision, cost_simulation, photography_cents, cost_source_id, requested_items, standard_adjustments FROM onboarding_assessment ORDER BY updated_at DESC, id DESC');
        foreach ($rows as &$row) {
            foreach (['requested_items', 'standard_adjustments'] as $key) {
                if ($row[$key] === null) {
                    unset($row[$key]);
                } else {
                    $row[$key] = json_decode($row[$key], true, 512, JSON_THROW_ON_ERROR);
                }
            }
            if ($row['cost_source_id'] === null) {
                unset($row['cost_source_id']);
            }
            if ($row['cost_simulation']) {
                $row['cost_simulation'] = true;
            } else {
                unset($row['cost_simulation'], $row['photography_cents']);
            }
            if ($row['pillow_sizes'] === null) {
                unset($row['pillow_sizes']);
            } else {
                $row['pillow_sizes'] = json_decode($row['pillow_sizes'], false, 512, JSON_THROW_ON_ERROR);
            }
            if ($row['simulation_language'] === null) {
                unset($row['pdf_revision'], $row['client_name'], $row['email'], $row['phone'], $row['updated_at']);
            } elseif ($row['updated_at'] !== null) {
                $row['updated_at'] = str_replace(' ', 'T', $row['updated_at']).'Z';
            }
            foreach (['layout', 'beds'] as $key) {
                $row[$key] = json_decode($row[$key], false, 512, JSON_THROW_ON_ERROR);
            }
        }

        return new JsonResponse($rows);
    }

    #[Route('/{id<\d+>}/pdf', methods: ['GET'])]
    public function pdf(Connection $db, int $id): Response
    {
        $pdf = $db->fetchOne('SELECT guide_pdf FROM onboarding_assessment
            WHERE id = ? AND simulation_language IS NOT NULL AND guide_pdf IS NOT NULL', [$id]);
        if ($pdf === false) {
            return new Response('', 404);
        }

        return new Response($pdf, 200, [
            'Content-Type'=>'application/pdf',
            'Content-Disposition'=>'inline; filename="HausIn-guide-'.$id.'.pdf"',
            'Cache-Control'=>'private, no-store',
            'X-Content-Type-Options'=>'nosniff',
        ]);
    }

    #[Route('/{id<\d+>}', methods: ['DELETE'])]
    public function deleteSimulation(Connection $db, Request $request, int $id): Response
    {
        $revision = $request->query->getInt('revision');
        if ($revision < 1) {
            return new JsonResponse(['error'=>'A simulation revision is required.'], 400);
        }

        // The PDF lives on this row. Never delete an onboarding assessment or a newer revision.
        $deleted = $db->executeStatement(
            'DELETE FROM onboarding_assessment WHERE id = ? AND revision = ? AND simulation_language IS NOT NULL',
            [$id, $revision]
        );
        if (!$deleted) {
            return new JsonResponse(['error'=>'This simulation changed or was deleted. Reload the page before continuing.'], 409);
        }

        return new Response(null, 204);
    }

    #[Route('', methods: ['POST'])]
    #[Route('/{id<\d+>}', methods: ['PUT'])]
    public function save(Connection $db, Request $request, ?int $id = null): JsonResponse
    {
        $input = $request->toArray();
        $name = is_string($input['name'] ?? null) ? trim($input['name']) : '';
        if ($name === '' || mb_strlen($name) > 120) {
            return new JsonResponse(['error'=>'Enter a property reference of up to 120 characters.'], 400);
        }

        $language = $input['simulation_language'] ?? null;
        if (!in_array($language, [null, 'en', 'es'], true)) {
            return new JsonResponse(['error'=>'Select English or Spanish.'], 400);
        }

        $cost = $input['cost_simulation'] ?? false;
        $fee = $input['photography_cents'] ?? null;
        if (!is_bool($cost) || ($cost && $language === null)
            || ($fee !== null && (!$cost || !is_int($fee) || $fee < 0 || $fee > 4294967295))) {
            return new JsonResponse(['error'=>'Check the simulation type and photography amount.'], 400);
        }

        $layout = $input['layout'] ?? null;
        $beds = $input['beds'] ?? null;
        if (!is_array($layout) || !is_array($beds) || !array_key_exists('dining_seats', $layout)) {
            return new JsonResponse(['error'=>'Check the layout and sleeping arrangements.'], 400);
        }
        try {
            ConfigurationStore::validatedRooms($layout, $beds);
        } catch (BadRequestHttpException|\InvalidArgumentException $error) {
            return new JsonResponse(['error'=>$error->getMessage()], 400);
        }

        $values = [
            'name'=>$name,
            'simulation_language'=>$language,
            'layout'=>json_encode($layout, JSON_THROW_ON_ERROR),
            'beds'=>json_encode((object) $beds, JSON_THROW_ON_ERROR),
        ];
        if ($language === null && array_key_exists('pillow_sizes', $input)) {
            $sizes = $input['pillow_sizes'];
            if (!is_array($sizes)) {
                return new JsonResponse(['error'=>'Check pillow sizes.'], 400);
            }
            foreach ($sizes as $key=>$size) {
                if (!isset($beds[$key]) || !preg_match('/^(studio|bedroom):[1-9]\d*$/D', (string) $key)
                    || !in_array($size, ['standard','king'], true)) {
                    return new JsonResponse(['error'=>'Choose Standard or King for each sleeping area.'], 400);
                }
            }
            $values['pillow_sizes'] = json_encode((object) $sizes, JSON_THROW_ON_ERROR);
        }
        if (array_key_exists('standard_adjustments', $input)) {
            $changes = $input['standard_adjustments'];
            if (!$cost || !is_array($changes) || !array_is_list($changes)) {
                return new JsonResponse(['error'=>'Check the Standard adjustments.'], 400);
            }
            $adjustments = [];
            foreach ($changes as $line) {
                $item = $line['item_id'] ?? null;
                $unit = $line['unit'] ?? null;
                $qty = $line['qty'] ?? null;
                // Zero explicitly excludes a line. Prices always come from the current cost reference.
                if (!is_int($item) || $item < 1 || isset($adjustments[$item]) || !in_array($unit, ['set','each'], true)
                    || !is_int($qty) || $qty < 0 || $qty > 9999) {
                    return new JsonResponse(['error'=>'Check Standard items and quantities.'], 400);
                }
                $adjustments[$item] = ['item_id'=>$item, 'unit'=>$unit, 'qty'=>$qty];
            }
            if ($adjustments) {
                $activeItems = $db->fetchAllKeyValue(
                    "SELECT id, procurement FROM unit_amenity_catalog WHERE kind='item' AND active=1"
                );
                foreach ($adjustments as $item=>$line) {
                    if (!UnitAmenityPurchases::allowsStandardAdjustment($activeItems, $item, $line['unit'])) {
                        return new JsonResponse(['error'=>'Reset Standard adjustments for unavailable items before saving.'], 400);
                    }
                }
            }
            $values['standard_adjustments'] = $adjustments ? json_encode(array_values($adjustments), JSON_THROW_ON_ERROR) : null;
        }
        if (array_key_exists('requested_items', $input)) {
            $requested = $input['requested_items'];
            if (!$cost || !is_array($requested) || !array_is_list($requested)) {
                return new JsonResponse(['error'=>'Check the On request selection.'], 400);
            }
            $items = [];
            foreach ($requested as $line) {
                $item = $line['item_id'] ?? null;
                $qty = $line['qty'] ?? null;
                $price = $line['quote_cents'] ?? null;
                if (!is_int($item) || $item < 1 || isset($items[$item]) || !is_int($qty) || $qty < 1 || $qty > 9999
                    || ($price !== null && (!is_int($price) || $price < 0 || $price > 2147483647))
                    || ($price === null && array_key_exists('quote_cents', $line) && isset($input['pdf_base64']))) {
                    return new JsonResponse(['error'=>'Check On request items, quantities and prices.'], 400);
                }
                $items[$item] = ['item_id'=>$item, 'qty'=>$qty];
                if ($price !== null) {
                    $items[$item]['quote_cents'] = $price;
                }
            }
            if ($items) {
                $ids = $db->fetchFirstColumn("SELECT id FROM unit_amenity_catalog WHERE kind='item' AND active=1 AND procurement='on_request'");
                if (array_diff(array_keys($items), $ids)) {
                    return new JsonResponse(['error'=>'Remove unavailable On request items before saving.'], 400);
                }
            }
            $values['requested_items'] = $items ? json_encode(array_values($items), JSON_THROW_ON_ERROR) : null;
        }
        if ($cost) {
            $values['photography_cents'] = $fee;
        }
        $metadata = [];
        if ($language !== null) {
            foreach ($beds as $counts) {
                if (isset($counts['sofa_bed'])) {
                    return new JsonResponse(['error'=>'Remove sofa beds from the simulation.'], 400);
                }
            }
            foreach (['client_name'=>160, 'email'=>254, 'phone'=>40] as $field=>$limit) {
                if (!array_key_exists($field, $input)) {
                    continue;
                }
                $value = $input[$field] ?? '';
                if (!is_string($value) || mb_strlen(trim($value)) > $limit) {
                    return new JsonResponse(['error'=>'Check the client name, email and phone.'], 400);
                }
                $value = trim($value);
                if ($field === 'email' && $value !== '' && !filter_var($value, FILTER_VALIDATE_EMAIL)) {
                    return new JsonResponse(['error'=>'Enter a valid email address.'], 400);
                }
                $metadata[$field] = $value === '' ? null : $value;
            }
            $now = new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
            $values['updated_at'] = $now->format('Y-m-d H:i:s');
            $values += $metadata;
            $metadata['updated_at'] = $now->format(DATE_ATOM);
        }
        $revision = $id === null ? 0 : ($input['revision'] ?? null);
        if (!is_int($revision)) {
            return new JsonResponse(['error'=>'Reload before editing again.'], 409);
        }
        if (array_key_exists('pdf_base64', $input)) {
            $encoded = $input['pdf_base64'];
            $complete = $cost
                ? isset($layout['bedroom'], $layout['pax'], $layout['bathroom'])
                : !in_array(null, array_diff_key($layout, ['dining_seats'=>true]), true)
                    && (!$layout['dining'] || $layout['dining_seats']);
            if ($language === null || !isset($metadata['client_name'], $metadata['email'], $metadata['phone']) || !$complete) {
                return new JsonResponse(['error'=>'Complete the simulation before saving a PDF.'], 400);
            }
            for ($i = 1; $i <= max(1, $layout['bedroom']); ++$i) {
                if (empty($beds[$layout['bedroom'] ? 'bedroom:'.$i : 'studio:1'])) {
                    return new JsonResponse(['error'=>'Complete the sleeping arrangements.'], 400);
                }
            }
            $pdf = is_string($encoded) && strlen($encoded) <= 1400000 ? base64_decode($encoded, true) : false;
            if (!$pdf || !str_starts_with($pdf, '%PDF-') || !str_ends_with(rtrim($pdf), '%%EOF')) {
                return new JsonResponse(['error'=>'Invalid or oversized PDF.'], 400);
            }
            // The same revision check protects the inputs and the stored document.
            $values['guide_pdf'] = $pdf;
            $values['pdf_revision'] = $metadata['pdf_revision'] = $revision + 1;
        }
        if ($id === null) {
            $source = $input['cost_source_id'] ?? null;
            if ($source !== null) {
                // The second report points to the first, whichever was created first.
                // A cost may already point to a non-simulation onboarding assessment.
                if ($language === null || !is_int($source) || !$db->fetchOne(
                    'SELECT s.id FROM onboarding_assessment s
                     LEFT JOIN onboarding_assessment parent ON parent.id = s.cost_source_id
                     WHERE s.id = ? AND s.cost_simulation = ? AND parent.simulation_language IS NULL',
                    [$source, (int) !$cost]
                )) {
                    return new JsonResponse(['error'=>'The source is unavailable or already paired. Reload before continuing.'], 409);
                }
                $values['cost_source_id'] = $source;
            }
            try {
                $db->insert('onboarding_assessment', $values + ['revision'=>1, 'cost_simulation'=>(int) $cost]);
            } catch (\Doctrine\DBAL\Exception\UniqueConstraintViolationException|\Doctrine\DBAL\Exception\ForeignKeyConstraintViolationException $e) {
                if ($source === null) {
                    throw $e;
                }
                return new JsonResponse(['error'=>'The source changed or already has a linked report. Reload to see the latest records.'], 409);
            }
            return new JsonResponse(['id'=>(int) $db->lastInsertId(), 'revision'=>1] + $metadata, 201);
        }
        // A simulation can change language but cannot overwrite an onboarding record.
        $kind = $language === null ? 'IS NULL' : 'IS NOT NULL';
        // Only server-defined column names enter the assignment list.
        $assignments = array_map(static fn(string $key) => $key.' = :'.$key, array_keys($values));
        if (!$db->executeStatement(
            'UPDATE onboarding_assessment SET '.implode(', ', $assignments).', revision = revision + 1
             WHERE id = :id AND revision = :revision AND cost_simulation = :cost AND simulation_language '.$kind,
            $values + ['id'=>$id, 'revision'=>$revision, 'cost'=>(int) $cost]
        )) {
            return new JsonResponse(['error'=>'This assessment changed. Reload before editing again.'], 409);
        }

        return new JsonResponse(['id'=>$id, 'revision'=>$revision + 1] + $metadata);
    }
}

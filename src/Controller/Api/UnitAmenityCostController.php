<?php

declare(strict_types=1);

namespace App\Controller\Api;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Platforms\SqlitePlatform;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Annotation\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;

#[IsGranted('ROLE_ADMIN')]
#[Route('/api/admin/unit-amenities/costs')]
final class UnitAmenityCostController extends AbstractController
{
    // Use each fitted sheet's stable catalog ID as the price reference for its complete set.
    private const SETS = [
        86 => ['size'=>'King', 'flat'=>90],
        87 => ['size'=>'Queen', 'flat'=>91],
        88 => ['size'=>'Double', 'flat'=>92],
        89 => ['size'=>'Single', 'flat'=>93],
    ];

    #[Route('', methods: ['GET'])]
    public function index(Connection $db): JsonResponse
    {
        $rows = $db->fetchAllAssociative('SELECT id, item_id, unit, set_name, provider, brand, website, purchase_cents, package_qty,
            selling_cents, package_selling_cents, reviewed_on, notes, active, second_option, revision FROM unit_amenity_cost ORDER BY reviewed_on DESC, id DESC');
        $parts = $this->parts($db);
        foreach ($rows as &$row) {
            $row['parts'] = $parts[$row['id']] ?? [];
            $row['format'] = $row['parts'] || $row['unit'] === 'set' ? 'set'
                : ($row['package_qty'] > 1 ? 'multipack' : 'individual');
            $row['active'] = (bool) $row['active'];
            $row['second_option'] = (bool) $row['second_option'];
        }
        return new JsonResponse(['rows'=>$rows, 'sets'=>self::SETS]);
    }

    private function parts(Connection $db, ?int $id = null): array
    {
        $rows = $db->fetchAllAssociative('SELECT cost_id, item_id, qty, allocated_cents, selling_cents
            FROM unit_amenity_cost_part'.($id ? ' WHERE cost_id=?' : '').' ORDER BY item_id', $id ? [$id] : []);
        $parts = [];
        foreach ($rows as $row) {
            $cost = $row['cost_id'];
            unset($row['cost_id']);
            $parts[$cost][] = $row;
        }
        return $parts;
    }

    private static function number(mixed $value, int $min = 0): int
    {
        if (!is_int($value) || $value < $min || $value > 2147483647) {
            throw new \InvalidArgumentException('Check item quantities and prices.');
        }
        return $value;
    }

    private static function purchase(array $input): array
    {
        $id = self::number($input['item_id'] ?? null, 1);
        $price = self::number($input['purchase_cents'] ?? null, 1);
        $qty = self::number($input['package_qty'] ?? null, 1);
        $sheet = isset(self::SETS[$id]);
        $format = $input['format'] ?? ($sheet ? 'set' : ($qty > 1 ? 'multipack' : 'individual'));
        $unit = $input['unit'] ?? ($sheet ? 'set' : 'each');
        $blocked = [85, ...array_column(self::SETS, 'flat')];
        $values = ['item_id'=>$id, 'package_qty'=>$qty, 'purchase_cents'=>$price, 'unit'=>$unit, 'set_name'=>null];
        $parts = $input['parts'] ?? [];
        if (!in_array($format, ['individual','multipack','set'], true)
            || !in_array($unit, ['each','set'], true)
            || ($sheet && ($format !== 'set' || $unit !== 'set'))
            || in_array($id, $blocked, true)
            || ($format !== 'set' && ($unit !== 'each' || ($format === 'individual') !== ($qty === 1)))
            || (($format !== 'set' || $sheet) && $parts !== [])) {
            throw new \InvalidArgumentException('Check the purchase format, selling unit and package quantity.');
        }
        $values['package_selling_cents'] = null;
        if ($format !== 'set' || $unit === 'set') {
            if (isset($input['package_selling_cents'])) {
                $package = self::number($input['package_selling_cents']);
                $values['package_selling_cents'] = $package;
                // Round half up in integer centavos without changing the entered package total.
                $values['selling_cents'] = intdiv($package + intdiv($qty, 2), $qty);
            } else {
                // Old clients send a price per item or set.
                $values['selling_cents'] = self::number($input['selling_cents'] ?? null);
            }
        }
        if ($format !== 'set' || $sheet) {
            return [$values, []];
        }

        $name = $input['set_name'] ?? null;
        if (!is_string($name) || trim($name) === '' || mb_strlen(trim($name)) > 150
            || !is_array($parts) || !array_is_list($parts) || count($parts) < 2) {
            throw new \InvalidArgumentException('Name the set and add at least two different items.');
        }
        $values['set_name'] = trim($name);
        $lines = [];
        // Component counts and selling prices describe one set. Allocations cover the whole package.
        $allocated = $total = 0;
        foreach ($parts as $part) {
            $item = self::number($part['item_id'] ?? null, 1);
            $count = self::number($part['qty'] ?? null, 1);
            if (isset($lines[$item]) || isset(self::SETS[$item]) || in_array($item, $blocked, true)) {
                throw new \InvalidArgumentException('Use each item once. Sheets have separate set prices.');
            }
            $cost = $sale = null;
            if ($unit === 'each') {
                $cost = self::number($part['allocated_cents'] ?? null);
                $sale = self::number($part['selling_cents'] ?? null);
                $allocated += $cost;
                $total = self::number($total + $sale * $count);
            }
            $lines[$item] = ['item_id'=>$item, 'qty'=>$count, 'allocated_cents'=>$cost, 'selling_cents'=>$sale];
        }
        if (!isset($lines[$id]) || ($unit === 'each' && $allocated !== $price)) {
            throw new \InvalidArgumentException('Include the main item and allocate the full purchase price.');
        }
        if ($unit === 'each') {
            $values['selling_cents'] = $total;
        }
        ksort($lines);
        return [$values, array_values($lines)];
    }

    #[Route('', methods: ['POST'])]
    #[Route('/{id<\d+>}', methods: ['PUT'])]
    public function save(Connection $db, Request $request, ?int $id = null): JsonResponse
    {
        $input = $request->toArray();
        $values = [];
        foreach (['provider'=>150, 'brand'=>150, 'website'=>2048, 'notes'=>2000, 'reviewed_on'=>10] as $key=>$limit) {
            $text = $input[$key] ?? '';
            if (!is_string($text) || mb_strlen(trim($text)) > $limit) {
                return new JsonResponse(['error'=>"Check $key (maximum $limit characters)."], 400);
            }
            $values[$key] = trim($text) === '' ? null : trim($text);
        }
        $url = $values['website'];
        if ($url !== null && (!filter_var($url, FILTER_VALIDATE_URL) || !preg_match('~^https?://~i', $url)
            || parse_url($url, PHP_URL_USER) !== null)) {
            return new JsonResponse(['error'=>'Enter a valid HTTP or HTTPS product link.'], 400);
        }
        $date = $values['reviewed_on'];
        if (!$values['provider'] || !$date || !preg_match('/^[1-9]\d{3}-\d{2}-\d{2}$/D', $date)
            || \DateTimeImmutable::createFromFormat('!Y-m-d', $date)?->format('Y-m-d') !== $date) {
            return new JsonResponse(['error'=>'Enter a provider and valid review date.'], 400);
        }
        try {
            [$purchase, $parts] = self::purchase($input);
            $values += $purchase;
        } catch (\InvalidArgumentException $e) {
            return new JsonResponse(['error'=>$e->getMessage()], 400);
        }
        $second = $input['second_option'] ?? false;
        if (!is_bool($input['active'] ?? null) || !is_bool($second) || ($second && $input['active'])) {
            return new JsonResponse(['error'=>'Choose a price status.'], 400);
        }
        $values['active'] = (int) $input['active'];
        $values['second_option'] = (int) $second;

        return $db->transactional(function () use ($db, $values, $input, $id, $parts) {
            // Serialize changes across different references for the same item.
            $lock = $db->getDatabasePlatform() instanceof SqlitePlatform ? '' : ' FOR UPDATE';
            $ids = $parts ? array_column($parts, 'item_id') : [$values['item_id']];
            foreach ($ids as $itemId) {
                $item = $db->fetchAssociative("SELECT active FROM unit_amenity_catalog WHERE id=? AND kind='item'".$lock, [$itemId]);
                if (!$item || (!$item['active'] && ($values['active'] || $values['second_option'] || !$id))) {
                    return new JsonResponse(['error'=>'Choose active amenity items.'], 400);
                }
            }
            $old = $id ? $db->fetchAssociative('SELECT * FROM unit_amenity_cost WHERE id=? AND item_id=?'.$lock,
                [$id, $values['item_id']]) : null;
            if ($id !== null && (!$old || ($input['revision'] ?? null) !== (int) $old['revision'])) {
                return new JsonResponse(['error'=>'Price changed. Reload before editing again.'], 409);
            }
            $previous = $old ? ($this->parts($db, $id)[$id] ?? []) : [];
            if ($previous && !array_key_exists('parts', $input)) {
                return new JsonResponse(['error'=>'Reload before editing this set.'], 409);
            }
            if ($old && !array_key_exists('brand', $input)) {
                $values['brand'] = $old['brand'];
            }
            // Preserve historical set contents. New mixed sets are one bath and one hand towel.
            if ($parts || $previous) {
                $composition = array_column($parts, 'qty', 'item_id');
                if ($previous ? ($composition !== array_column($previous, 'qty', 'item_id') || $values['set_name'] !== $old['set_name'])
                    : ($values['item_id'] !== 136 || $values['set_name'] !== 'Towels' || $composition !== [136=>1, 138=>1])) {
                    return new JsonResponse(['error'=>'Choose a predefined set with its original contents.'], 400);
                }
            }
            if ($values['active'] || $values['second_option']) {
                // A purchasing fallback competes only with another fallback, never with a current price.
                $slot = $values['active'] ? 'active' : 'second_option';
                // A split set supplies several current prices. Retire an overlapping reference as a whole.
                $keys = $values['unit'] === 'each' ? $ids : [$values['item_id']];
                $marks = implode(',', array_fill(0, count($keys), '?'));
                $db->executeStatement("UPDATE unit_amenity_cost SET $slot=0, revision=revision+1
                    WHERE $slot=1 AND id<>? AND unit=? AND (item_id IN ($marks) OR id IN (
                      SELECT cost_id FROM unit_amenity_cost_part WHERE selling_cents IS NOT NULL AND item_id IN ($marks)
                    ))", [$id ?? 0, $values['unit'], ...$keys, ...$keys]);
            }
            // Reopening a legacy unit price must not create a price revision by itself.
            if ($old && $old['package_selling_cents'] === null && $values['package_selling_cents'] !== null) {
                $old['package_selling_cents'] = $old['selling_cents'] * $old['package_qty'];
            }
            // Keep the previous supplier and prices whenever a reference is repriced.
            $priceFields = array_flip([
                'provider', 'brand', 'purchase_cents', 'package_qty', 'selling_cents', 'package_selling_cents', 'unit', 'set_name',
            ]);
            if ($old && ($previous !== $parts || array_diff_assoc(array_intersect_key($values, $priceFields), $old))) {
                if ($old['active'] || $old['second_option']) {
                    $db->update('unit_amenity_cost', ['active'=>0, 'second_option'=>0, 'revision'=>$old['revision']+1], ['id'=>$id]);
                }
                $old = null;
            }
            if (!$old) {
                $db->insert('unit_amenity_cost', $values);
                $newId = (int) $db->lastInsertId();
                foreach ($parts as $part) {
                    $db->insert('unit_amenity_cost_part', ['cost_id'=>$newId] + $part);
                }
                return new JsonResponse(['id'=>$newId], 201);
            }
            $db->update('unit_amenity_cost', $values + ['revision'=>$old['revision']+1], ['id'=>$id]);
            return new JsonResponse(['id'=>$id]);
        });
    }
}

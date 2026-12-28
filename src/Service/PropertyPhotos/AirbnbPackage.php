<?php

namespace App\Service\PropertyPhotos;

use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

final class AirbnbPackage
{
    // Only canonical room names can enter public filenames. Never use a custom name or upload path.
    private const SPACES = [
        'bedroom'=>'Bedroom', 'sleeping area'=>'Sleeping Area', 'bathroom'=>'Full Bathroom',
        'full bathroom'=>'Full Bathroom', 'full bath'=>'Full Bathroom', 'half bathroom'=>'Half Bathroom',
        'half bath'=>'Half Bathroom', 'kitchen'=>'Full Kitchen', 'full kitchen'=>'Full Kitchen',
        'kitchenette'=>'Kitchenette', 'dining room'=>'Dining Area', 'dining area'=>'Dining Area',
        'living room'=>'Living Room', 'balcony'=>'Balcony', 'terrace'=>'Terrace', 'patio'=>'Patio',
        'rooftop'=>'Rooftop', 'private rooftop'=>'Rooftop', 'rooftop pool'=>'Rooftop Pool',
        'private pool'=>'Pool', 'pool'=>'Pool', 'jacuzzi'=>'Hot Tub', 'private jacuzzi'=>'Hot Tub',
        'hot tub'=>'Hot Tub', 'washing machine'=>'Laundry Area', 'laundry machine'=>'Laundry Area',
        'laundry room'=>'Laundry Area', 'laundry area'=>'Laundry Area', 'office'=>'Office',
        'office area'=>'Workspace', 'working area'=>'Workspace', 'workspace'=>'Workspace',
        'kids club'=>'Childrens Playroom', 'childrens playroom'=>'Childrens Playroom',
        'exterior'=>'Exterior', 'game room'=>'Game Room', 'garage'=>'Garage', 'gym'=>'Gym',
        'movie theater'=>'Movie Theater',
    ];

    public static function name(string $division): string
    {
        $key = strtolower(trim(str_replace(["'", '’', '-'], ['', '', ' '], $division)));
        if (preg_match('/^(bedroom|bathroom|full bathroom|half bathroom|half bath) ([1-9][0-9]?)$/D', $key, $m)) {
            return self::SPACES[$m[1]].' '.$m[2];
        }
        return self::SPACES[$key] ?? 'Additional Photos';
    }

    public static function ids(array $view, bool $brief): array
    {
        $channel = $view['channels']['Airbnb'];
        $ids = $channel['order'];
        if ($brief) {
            return array_column(array_filter($view['active'], static fn ($p) =>
                $p['type'] === 'unit' || in_array($p['id'], $ids, true)), 'id');
        }
        $assigned = array_column(array_filter($view['active'], static fn ($p) =>
            !in_array(strtolower(trim($p['division'] ?? '')), ['', 'unassigned', 'archived'], true)), 'id');
        $ids = array_values(array_intersect($ids, $assigned));
        $main = in_array($channel['main'], $ids, true) ? $channel['main'] : null;
        return $main ? array_merge([$main], array_values(array_diff($ids, [$main]))) : $ids;
    }

    public static function manifest(array $input, array $photos, int $unit): string
    {
        $facts = $input['facts'] ?? [];
        if (!is_array($facts) || strlen(json_encode($facts, JSON_THROW_ON_ERROR)) > 200000) {
            throw new BadRequestHttpException('Invalid listing facts.');
        }
        return json_encode(['format'=>'hausin-unit-brief-v1','unitId'=>$unit,'facts'=>array_intersect_key($facts,
            array_flip(['city','type','capacity','layout','rooms','amenities','propertyLayout','sleepingArrangements','unitAmenities','condo','listing','about'])),
            'photos'=>$photos], JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
    }

    public static function draft(string $path, int $unit): array
    {
        $zip = new \ZipArchive();
        $invalid = new BadRequestHttpException('Check the listing ZIP and unit.');
        if ($zip->open($path, \ZipArchive::RDONLY) !== true) throw $invalid;
        try {
            $info = $zip->statIndex(0);
            if ($zip->numFiles !== 1 || !$info || $info['name'] !== 'listing.json'
                || $info['size'] > 100000 || $info['comp_method'] !== \ZipArchive::CM_STORE) throw $invalid;
            $value = json_decode((string)$zip->getFromIndex(0, 100001), true, 5);
            $listing = $value['listing'] ?? null;
            $limits = ['title'=>50, 'summary'=>500, 'property'=>10000, 'access'=>10000, 'notes'=>10000];
            if (is_array($listing) && array_key_exists('publicAlias', $listing)) {
                if (!is_string($listing['publicAlias']) || !preg_match('/^[a-z]+(?:-[a-z]+)*$/D', $listing['publicAlias'])) throw $invalid;
                $limits['publicAlias'] = 40;
            }
            if (($value['format'] ?? '') !== 'hausin-listing-v1' || ($value['unitId'] ?? null) !== $unit
                || !is_array($listing) || count($listing) !== count($limits)) throw $invalid;
            foreach ($limits as $key=>$max) {
                if (!is_string($listing[$key] ?? null) || !trim($listing[$key]) || mb_strlen($listing[$key]) > $max) throw $invalid;
            }
            return $listing;
        } finally {
            $zip->close();
        }
    }

    public static function descriptions(array $photos): string
    {
        $escape = static fn ($text) => htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $html = <<<'HTML'
<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Airbnb photo descriptions</title>
<style>body{max-width:960px;margin:auto;padding:24px;color:#163a39;font:16px/1.5 system-ui}
article{display:grid;grid-template-columns:32% 1fr;gap:24px;padding:22px 0;border-top:1px solid #ccd}
img{width:100%;border-radius:10px}h2{margin:0;font-size:18px}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:4px 0 16px}
button{background:#166d65;color:white;border:0;border-radius:5px;padding:5px 10px;cursor:pointer}</style>
<h1>Airbnb photo descriptions</h1><p>Extract the ZIP before opening this file. Check the cover and first five after uploading.</p>
HTML;
        foreach ($photos as $p) {
            $html .= '<article><img loading="lazy" src="'.$p['file'].'" alt="'.$escape($p['alt']).'"><div><h2>'.$p['file'].'</h2>';
            $html .= '<p>'.($p['source'] === 'condo' ? 'Shared · ' : '').$escape($p['space']).'</p>';
            foreach (['description'=>'Area description','caption'=>'Caption','alt'=>'Visual description (Alt text)'] as $key=>$label) {
                if ($p[$key] !== '') $html .= '<strong>'.$label.'</strong> <button>Copy</button><p>'.$escape($p[$key]).'</p>';
            }
            $html .= '</div></article>';
        }
        return $html.<<<'HTML'
<script>
for(const b of document.querySelectorAll('button')) b.onclick=async()=>{
 const p=b.nextElementSibling;
 try{await navigator.clipboard.writeText(p.textContent);b.textContent='Copied'}
 catch{getSelection().selectAllChildren(p);b.textContent='Selected — copy manually'}
 setTimeout(()=>b.textContent='Copy',2000);
};
</script></html>
HTML;
    }
}

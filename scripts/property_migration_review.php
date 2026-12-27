<?php

declare(strict_types=1);

use App\Service\PropertyConfiguration\LayoutSuggestions;

/** Private operator worksheet. Never include this file in the transfer ZIP. */
function writePropertyReview(string $dir,array $units,array $names,array $preview): void
{
    $file = fopen($dir.'/units.csv','xb');
    if (!$file) throw new RuntimeException('Cannot create private unit review.');
    $write = static function (array $fields) use ($file) {
        if (false === fputcsv($file,$fields,',','"','')) throw new RuntimeException('Could not write review.');
    };
    $write(['Unit ID','Unit','Action','Suggested bedrooms','Suggested bathrooms','Suggested capacity','Bed assignment','Review legacy data']);
    foreach ($units as $row) {
        $id = $row['id'];
        $name = $names[$id];
        if (preg_match('/^\s*[=+\-@]/u',$name)) $name = "'".$name;
        $eligible = in_array($id,$preview['eligible'],true);
        $action = match (true) {
            $id===1=>'Transfer configured pilot',
            $eligible=>'Suggest only',
            in_array($id,$preview['skipped'],true)=>'Review type',
            default=>'Leave unchanged',
        };
        $plan = $eligible ? LayoutSuggestions::plan($row) : null;
        $beds = [];
        foreach ($plan['beds'] ?? [] as $types) {
            foreach ($types as $type=>$quantity) $beds[] = $quantity.' x '.$type;
        }
        $layout = $plan['layout'] ?? [];
        $write([$id,$name,$action,$layout['bedroom'] ?? '',$layout['bathroom'] ?? '',$layout['pax'] ?? '',
            implode(', ',$beds),implode(', ',array_map(static fn ($field) => match ($field) {
                'pax'=>'Guest capacity','baths'=>'Bathrooms','beds'=>'Beds',
            },$plan['review'] ?? []))]);
    }
    fclose($file);
}

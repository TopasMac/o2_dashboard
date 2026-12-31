<?php

declare(strict_types=1);

namespace App\Communications;

use Twig\Environment;
use Twig\Loader\FilesystemLoader;

final class XifraMessage
{
    public const LOGO_CID = 'hausin-logo@myhausin.com';

    /** @return array{subject:string,summary:string,text:string,html:string,logo:string} */
    public static function render(string $unit, string $guest, int $pax, string $in, string $out): array
    {
        static $twig;
        $root = dirname(__DIR__, 2);
        $twig ??= new Environment(new FilesystemLoader($root.'/templates/communications'), [
            'autoescape'=>'html', 'strict_variables'=>true,
        ]);
        $logo = file_get_contents($root.'/website/public/logo.png');
        if (!$logo) throw new \RuntimeException('HausIn logo unavailable.');
        $fields = ['Departamento'=>$unit, 'Nombre'=>$guest, 'Pax'=>$pax, 'Check In'=>$in, 'Check Out'=>$out];
        $lines = [];
        foreach ($fields as $label=>$value) $lines[] = "$label: $value";
        $summary = implode("\n", $lines);

        return [
            'subject'=>'Nueva Reserva - Xifra '.$unit,
            'summary'=>$summary,
            'text'=>"Nueva Reserva\n\n$summary\n\nHausIn\nRental Management Services\nAntónio Pedro\n+52 984 165 3140",
            'html'=>$twig->render('xifra.html.twig', ['fields'=>$fields, 'logoCid'=>self::LOGO_CID]),
            'logo'=>$logo,
        ];
    }
}

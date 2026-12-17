<?php

declare(strict_types=1);

namespace App\Tests\Service\Reports;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Twig\Environment;
use Twig\Loader\FilesystemLoader;
use Twig\TwigFunction;

final class OwnerReportCommissionTest extends TestCase
{
    public static function layouts(): iterable
    {
        yield 'Client Airbnb' => ['CLIENT', 'Airbnb', 'Past'];
        yield 'Client private' => ['CLIENT', 'Private', 'Past'];
        yield 'Owners2' => ['OWNERS2', 'Airbnb', 'Past'];
        yield 'Owners2 cancelled' => ['OWNERS2', 'Airbnb', 'Cancelled'];
    }

    #[DataProvider('layouts')]
    public function testCommissionCells(string $paymentType, string $source, string $status): void
    {
        $twig = new Environment(new FilesystemLoader(dirname(__DIR__, 3).'/templates'));
        foreach (['absolute_url', 'asset'] as $name) {
            $twig->addFunction(new TwigFunction($name, static fn (string $path): string => $path));
        }

        $rows = [];
        foreach ([15.488, '15.488', 18.5, 20, 0, 18.272, 10.05, null] as $rate) {
            $rows[] = [
                'source' => $source, 'status' => $status, 'guestName' => 'Example',
                'commissionPercent' => $rate, 'taxPercent' => 12,
            ];
        }
        $html = $twig->render('reports/owner_report.pdf.twig', [
            'summary' => ['paymentType' => $paymentType],
            'reservas' => $rows,
        ]);
        $document = new \DOMDocument();
        $document->loadHTML($html, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
        $cells = (new \DOMXPath($document))->query(
            '//table[@class="reservas"]/tbody/tr[td[normalize-space(.)="Example"]]/td[last()-2]'
        );
        self::assertSame(
            ['15,49%', '15,49%', '18,5%', '20%', '0%', '18,27%', '10,05%', ''],
            array_map(static fn (\DOMNode $cell): string => trim($cell->textContent), iterator_to_array($cells))
        );
    }
}

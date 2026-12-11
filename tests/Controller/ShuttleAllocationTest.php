<?php

namespace App\Tests\Controller;

use App\Entity\{ServiceJob, ShuttleAllocation, TransactionCategory, Unit, UnitDocument};
use PHPUnit\Framework\TestCase;

final class ShuttleAllocationTest extends TestCase
{
    public function testPostingFollowsTheMarginAndSurvivesBreakEven(): void
    {
        $job = new ServiceJob((new Unit())->setCity('Tulum'), new TransactionCategory(), new \DateTimeImmutable(), 'Ride');
        $line = new ShuttleAllocation($job, 'request');
        $date = new \DateTimeImmutable('2026-12-10');
        $line->revise($date, 'Guest', 'Airport ride', 'Receipt', '99.99', '100.00');
        $posting = $line->posting();
        self::assertSame('Ingreso', $posting->getType());
        self::assertSame('0.01', $posting->getAmount());
        self::assertSame('Owners2_Tulum', $posting->getCostCentre());
        self::assertSame('Receipt', $posting->getComments());
        $line->revise($date, 'Client', 'Return ride', null, '100.00', '98.23');
        self::assertSame($posting, $line->posting());
        self::assertSame('Gasto', $posting->getType());
        self::assertSame('1.77', $posting->getAmount());
        $receipt = (new UnitDocument())->setFilename('receipt.pdf')->setS3Url('https://example.invalid/receipt.pdf');
        $line->attach($receipt);
        $line->revise($date, 'Guest', 'Return ride', null, '100', '100');
        self::assertNull($line->posting());
        self::assertSame('100', $line->row()['paid']);
        self::assertSame('shuttle', $line->row()['lineType']);
        self::assertSame([['name' => 'receipt.pdf', 'url' => 'https://example.invalid/receipt.pdf']], $line->row()['documents']);
        $line->revise($date, 'Guest', 'Return ride', null, '0.00', '14.20');
        self::assertSame('14.20', $line->posting()->getAmount());
        self::assertSame(1, $line->row()['attachmentCount']);
    }
}

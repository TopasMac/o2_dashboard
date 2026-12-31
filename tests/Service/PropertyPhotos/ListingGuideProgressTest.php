<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Service\PropertyPhotos\ListingGuideProgress;
use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

final class ListingGuideProgressTest extends TestCase
{
    public function testDoesNotOverwriteAnotherAdminsChecksOrReseedClearedProgress(): void
    {
        $db = $this->createMock(Connection::class);
        $db->method('transactional')->willReturnCallback(fn ($run) => $run());
        $db->method('fetchOne')->willReturn(1, false, 1, '{"field:0":true}', 1, '[]');
        $db->expects(self::once())->method('insert')->with('unit_listing_guide', [
            'unit_id'=>1, 'checks_json'=>'{"field:0":true}',
        ]);
        $db->expects(self::once())->method('update')->with('unit_listing_guide',
            ['checks_json'=>'{"field:8":true,"photos:ready":true,"field:0":true}'], ['unit_id'=>1]);
        $progress = new ListingGuideProgress($db);
        $seed = ['seed'=>true, 'changes'=>['field:0'=>true]];
        self::assertSame(['field:0'=>true], $progress->update(1, $seed));
        self::assertCount(3, $progress->update(1, ['changes'=>['field:8'=>true, 'photos:ready'=>true]]));
        self::assertSame([], $progress->update(1, $seed));
    }

    public function testRejectsPrivateContent(): void
    {
        $progress = new ListingGuideProgress($this->createMock(Connection::class));
        $this->expectException(BadRequestHttpException::class);
        $progress->update(1, ['changes'=>['field:0'=>'text']]);
    }
}

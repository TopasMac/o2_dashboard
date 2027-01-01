<?php

namespace App\Tests\Service\PropertyPhotos;

use App\Service\PropertyPhotos\ListingDrafts;
use Doctrine\DBAL\DriverManager;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

final class ListingDraftsTest extends TestCase
{
    public function testScopedRevisionAndSharedCondo(): void
    {
        $db = DriverManager::getConnection(['driver'=>'pdo_sqlite','memory'=>true]);
        $db->executeStatement('CREATE TABLE airbnb_listing_draft(scope_key TEXT PRIMARY KEY, revision INT, payload TEXT)');
        $store = new ListingDrafts($db);
        $input = ['scope'=>'listing-1','revision'=>0,'value'=>['title'=>'Example']];
        self::assertSame(1, $store->save(1, 7, $input));
        self::assertSame('Example', $store->read(1,7)['listing-1']['value']->title);
        self::assertSame([], $store->read(2,7));
        $store->save(null,7,['scope'=>'condo-7']+$input);
        self::assertArrayHasKey('condo-7',$store->read(2,7));
        self::assertSame([], $store->read(2,8));
        try { $store->save(2,7,$input); self::fail(); } catch (BadRequestHttpException) {}
        self::assertSame(2, $store->save(1, 7, ['revision'=>1]+$input));
        $store->save(1,7,['scope'=>'cover-1','revision'=>0,'value'=>['layer'=>null]]);
        self::assertSame([], (array)$store->read(1,7)['cover-1']['value']);
        $this->expectException(ConflictHttpException::class);
        $store->save(1,7,['revision'=>1]+$input);
    }
}

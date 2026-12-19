<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Service\MyTaskInput;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class MyTaskInputTest extends TestCase
{
    public function testTitleAloneCreatesPendingTask(): void
    {
        self::assertSame([
            'title' => 'Call owner', 'description' => null, 'notes' => null, 'association' => null,
            'due_date' => null, 'priority' => 'normal', 'status' => 'pending',
        ], MyTaskInput::create(['title' => ' Call owner ']));
    }

    public function testPatchOnlyChangesSuppliedFields(): void
    {
        foreach ([null, ['type'=>'unit','unit_id'=>7], ['type'=>'hausin'], ['type'=>'housekeepers']] as $association) {
            $patch = ['association'=>$association, 'notes'=>null, 'due_date'=>null];
            self::assertSame($patch, MyTaskInput::update($patch));
        }
        foreach (['pending','in_progress','waiting','completed','cancelled'] as $status) {
            self::assertSame(['status'=>$status], MyTaskInput::update(['status'=>$status]));
        }
        $patch = ['priority'=>'high', 'due_date'=>'2028-02-29'];
        self::assertSame($patch, MyTaskInput::update($patch));
    }

    public static function invalid(): iterable
    {
        foreach ([
            ['title'=>"One\nTwo"], ['description'=>"One\rTwo"], ['description'=>str_repeat('a',501)], ['description'=>true],
            [], ['title'=>'  '], ['title'=>str_repeat('é',256)], ['notes'=>false],
            ['due_date'=>'2027-02-29'], ['due_date'=>'2026-2-01'], ['due_date'=>'0000-01-01'],
            ['status'=>'overdue'], ['priority'=>'urgent'], ['assigned_to_id'=>2],
            ['created_by_id'=>2], ['completed_at'=>null], ['unit_id'=>42],
            ['association'=>['type'=>'unit']], ['association'=>['type'=>'unit','unit_id'=>0]],
            ['association'=>['type'=>'hausin','unit_id'=>1]], ['association'=>'unit'],
        ] as $input) {
            yield [$input];
        }
    }

    #[DataProvider('invalid')]
    public function testInvalidPatch(array $input): void
    {
        $this->expectException(\InvalidArgumentException::class);
        MyTaskInput::update($input);
    }

    public function testCreationCannotOverrideInitialStatus(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        MyTaskInput::create(['title'=>'Call owner','status'=>'completed']);
    }

    public function testCreationRequiresTitle(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        MyTaskInput::create(['notes'=>'Only notes']);
    }
}

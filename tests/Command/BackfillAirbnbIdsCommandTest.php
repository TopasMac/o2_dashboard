<?php

namespace App\Tests\Command;

use App\Command\BackfillAirbnbIdsCommand;
use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Console\Tester\CommandTester;

final class BackfillAirbnbIdsCommandTest extends TestCase
{
    public function testPreviewAndApplyOnlyFillMissingValues(): void
    {
        $db = $this->database([
            $this->row(1, null, '123'),
            $this->row(2, '456', '456'),
            $this->row(3, null, null),
        ]);
        $db->expects(self::once())->method('update')->with('unit', ['airbnb_id' => '123'], ['id' => 1]);
        $tester = new CommandTester(new BackfillAirbnbIdsCommand($db));
        self::assertSame(0, $tester->execute([]));
        self::assertStringContainsString('Would fill 1', $tester->getDisplay());
        self::assertSame(0, $tester->execute(['--apply' => true]));
    }

    public function testConflictsAndDuplicatesStopBeforeAnyWrite(): void
    {
        foreach ([$this->row(2, '456', '789'), $this->row(2, '123', null)] as $conflict) {
            $db = $this->database([$this->row(1, null, '123'), $conflict]);
            $db->expects(self::never())->method('update');
            $tester = new CommandTester(new BackfillAirbnbIdsCommand($db));
            self::assertSame(1, $tester->execute(['--apply' => true]));
        }
    }

    private function database(array $rows): Connection
    {
        $db = $this->createMock(Connection::class);
        $db->method('transactional')->willReturnCallback(fn ($work) => $work($db));
        $db->method('fetchAllAssociative')->willReturn($rows);

        return $db;
    }

    private function row(int $id, ?string $stored, ?string $listing): array
    {
        return [
            'id' => $id,
            'airbnb_id' => $stored,
            'airbnb_ical' => $listing ? "https://www.airbnb.com/calendar/ical/$listing.ics" : null,
        ];
    }
}

<?php

namespace App\Tests\Controller;

use App\Controller\Api\CheckActivityController;
use PHPUnit\Framework\TestCase;

final class CleaningActivityCompletionTest extends TestCase
{
    public function testCompletionUsesStoredCancunTimeAndRecordedEmployee(): void
    {
        $result = CheckActivityController::cleaningCompletion([
            'doneAt' => '2026-12-03 14:20:00', 'doneById' => 4,
            'doneByShortName' => 'Jovita', 'doneByName' => 'Full employee name', 'doneByRoles' => '["ROLE_EMPLOYEE"]',
        ]);
        self::assertSame('2026-12-03T14:20:00-05:00', $result['doneAt']);
        self::assertSame(['id' => 4, 'name' => 'Jovita'], $result['performedBy']);
        self::assertNull($result['doneBy']);
    }

    public function testChecklistCompletionIsUtcRatherThanCancunWallTime(): void
    {
        $result = CheckActivityController::cleaningCompletion([
            'doneAt' => '2026-12-03 19:20:00', 'checklistCompletion' => true,
        ]);
        self::assertSame('2026-12-03T19:20:00+00:00', $result['doneAt']);
    }

    public function testKnownAdminAndFallbackEmployeeName(): void
    {
        $result = CheckActivityController::cleaningCompletion([
            'actorId' => 5, 'actorName' => 'Test admin', 'actorRoles' => '["ROLE_ADMIN"]',
        ]);
        self::assertSame(['id' => 5, 'name' => 'Test admin', 'isAdmin' => true], $result['doneBy']);
        self::assertNull($result['doneAt']);
    }

    public function testNewAuditUsesUtcTimeAndSeparatesRosarioFromAdmin(): void
    {
        $result = CheckActivityController::cleaningCompletion([
            'doneAt' => '2026-12-03 14:20:00', 'completionRecordedAt' => '2026-12-03 19:20:00',
            'doneById' => 8, 'doneByShortName' => 'Rosario',
            'actorId' => 1, 'actorName' => 'Test administrator', 'actorRoles' => '["ROLE_ADMIN"]',
        ]);
        self::assertSame('2026-12-03T19:20:00+00:00', $result['doneAt']);
        self::assertSame('Rosario', $result['performedBy']['name']);
        self::assertTrue($result['doneBy']['isAdmin']);
    }

    public function testNewUnit51AuditShowsAdminAsPerformerWithoutAnEmployee(): void
    {
        $result = CheckActivityController::cleaningCompletion([
            'completionRecordedAt' => '2026-12-03 19:20:00', 'unitId' => 51,
            'unitCity' => 'Playa del Carmen', 'cleaningType' => 'owner',
        ]);
        self::assertSame(['id' => null, 'name' => 'Admin'], $result['performedBy']);
        self::assertNull($result['doneBy']);
    }

    public function testMissingActorIsNeverInferredFromAssignedCleanerOrTime(): void
    {
        self::assertSame(['doneAt' => null, 'performedBy' => null, 'doneBy' => null], CheckActivityController::cleaningCompletion([]));
        $result = CheckActivityController::cleaningCompletion(['doneAt' => '2026-12-03 14:20:00', 'assignedToId' => 4]);
        self::assertNull($result['doneBy']);
    }

    public function testCleanerOnlyReceivesAssignmentInstructionsAndSeparateOperationalNotes(): void
    {
        $cleaner = (new \App\Entity\Employee())->setArea('Cleaner');
        $row = [
            'guest' => 'Private guest', 'notes' => 'Reservation only',
            'check_in_notes' => 'Early arrival', 'check_out_notes' => 'Late checkout',
            'cleaning_notes' => 'Extra linen', 'cleaner_notes' => 'Checklist report',
        ];
        $visible = CheckActivityController::activityRowForViewer($row, $cleaner, false);
        self::assertNull($visible['notes']);
        self::assertSame('Extra linen', $visible['cleaning_notes']);
        self::assertNull($visible['check_in_notes']);
        self::assertNull($visible['check_out_notes']);
        self::assertNull($visible['guest']);
        self::assertSame('Checklist report', $visible['cleaner_notes']);
        self::assertSame($row, CheckActivityController::activityRowForViewer($row, $cleaner, true));
        self::assertSame($row, CheckActivityController::activityRowForViewer($row, null, false));

        foreach ([null, '  Reservation only ', 'Created from iCal (missing Airbnb email import). Event #123. Please complete guest/payout fields.'] as $legacy) {
            $row['cleaning_notes'] = $legacy;
            self::assertNull(CheckActivityController::activityRowForViewer($row, $cleaner, false)['cleaning_notes']);
        }
        $row['notes'] = null;
        $row['cleaning_notes'] = 'Linked reservation text';
        self::assertNull(CheckActivityController::activityRowForViewer($row, $cleaner, false, 'Linked reservation text')['cleaning_notes']);
    }
}

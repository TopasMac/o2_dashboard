<?php

declare(strict_types=1);

namespace App\Service\Reports;

/** Report-only SQL predicates. Missing unit links do not exclude company-level records. */
final class FinancialResultsUnitScope
{
    public const UNIT = "LOWER(TRIM(COALESCE(u.status, ''))) <> 'alor'";

    // Older slices can retain a different unit reference from their parent booking.
    public const SLICE = "NOT EXISTS (
        SELECT 1 FROM unit excluded WHERE excluded.id = bms.unit_id AND LOWER(TRIM(excluded.status)) = 'alor'
    ) AND NOT EXISTS (
        SELECT 1 FROM all_bookings parent JOIN unit excluded ON excluded.id = parent.unit_id
        WHERE parent.id = bms.booking_id AND LOWER(TRIM(excluded.status)) = 'alor'
    )";
}

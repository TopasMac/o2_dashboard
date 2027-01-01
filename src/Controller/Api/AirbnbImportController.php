<?php
namespace App\Controller\Api;

use App\Entity\AirbnbEmailImport;
use App\Entity\AllBookings;
use App\Service\AirbnbCalendarGuard;
use App\Service\AirbnbReservationLock;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Annotation\Route;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use App\Service\BookingProcessingService;
use App\Service\AirbnbEmailPayoutCorrector;

class AirbnbImportController extends AbstractController
{
    public function __construct(private AirbnbCalendarGuard $guard, private BookingProcessingService $bookingProcessor) {}

    #[Route('/api/airbnb-import', name: 'airbnb_import', methods: ['POST'])]
    public function import(Request $request, EntityManagerInterface $em, AirbnbEmailPayoutCorrector $payoutCorrector): JsonResponse
    {
        $data = json_decode($request->getContent(), true);
        $body = $data['body'] ?? '';

        if (!$body) {
            return new JsonResponse(['error' => 'Missing body'], 400);
        }

        // Extract confirmation code using regex
        if (preg_match('/CONFIRMATION CODE\s+([A-Z0-9]+)/i', $body, $matches)) {
            $reservationCode = strtoupper($matches[1]);
        } else {
            return new JsonResponse(['error' => 'Could not extract reservation code'], 422);
        }

        $db = $em->getConnection();
        return AirbnbReservationLock::run($db, $reservationCode, fn () => $db->transactional(
            function () use ($em, $reservationCode, $payoutCorrector, $data): JsonResponse {
                $bookings = $this->guard->bookings($reservationCode, true);
                if (count($bookings) > 1) {
                    return new JsonResponse(['error' => 'Ambiguous reservation code'], 409);
                }
                if ($bookings && !$this->guard->isPlaceholder($bookings[0])) {
                    return new JsonResponse(['success' => true, 'status' => 'duplicate', 'code' => $reservationCode]);
                }
                // A staging row alone does not establish a completed import.
                if ($em->getConnection()->fetchOne('SELECT id FROM airbnb_email_import WHERE confirmation_code = ?', [$reservationCode])) {
                    return new JsonResponse(['error' => 'Existing import requires review'], 409);
                }

                return $this->importEmail($data, $reservationCode, $em, $payoutCorrector, $bookings[0] ?? null);
            }));
    }

    private function importEmail(array $data, string $reservationCode, EntityManagerInterface $em, AirbnbEmailPayoutCorrector $payoutCorrector, ?AllBookings $booking): JsonResponse
    {
        $guestName = $data['guestName'] ?? '';
        $body = $data['body'];
        $lines = explode("\n", $body);

        // Extract listing name more flexibly
        $listingName = null;
        foreach ($lines as $i => $line) {
            if (stripos($line, 'Entire home/flat') !== false) {
                for ($j = $i - 1; $j >= $i - 4 && $j >= 0; $j--) {
                    if (trim($lines[$j]) !== '') {
                        $listingName = trim($lines[$j]);
                        break;
                    }
                }
                break;
            }
        }

        // Extract number of guests
        $guests = null;
        foreach ($lines as $i => $line) {
            if (trim($line) === 'GUESTS' && isset($lines[$i + 2])) {
                if (preg_match('/(\d+)/', $lines[$i + 2], $match)) {
                    $guests = (int) $match[1];
                }
                break;
            }
        }

        // Extract check-in and check-out dates
        $checkIn = null;
        $checkOut = null;

        // Normalize newlines
        $lines = preg_split('/\r\n|\r|\n/', $body);

        // Extract Check-in
        foreach ($lines as $i => $line) {
            if (stripos($line, 'Check-in') !== false && isset($lines[$i + 2])) {
                if (preg_match('/\b(\d{1,2})\s+([A-Za-z]{3,9})\b/', $lines[$i + 2], $match)) {
                    $checkIn = $match[1] . ' ' . $match[2];
                }
            }
            if ($checkIn) break;
        }

        // Extract Checkout
        foreach ($lines as $i => $line) {
            if (stripos($line, 'Checkout') !== false && isset($lines[$i + 2])) {
                if (preg_match('/\b(\d{1,2})\s+([A-Za-z]{3,9})\b/', $lines[$i + 2], $match)) {
                    $checkOut = $match[1] . ' ' . $match[2];
                }
            }
            if ($checkOut) break;
        }

        if ($listingName === null) {
            return new JsonResponse(['error' => 'Missing listing name'], $booking ? 409 : 422);
        }
        $record = new AirbnbEmailImport();
        $receivedDate = isset($data['receivedDate']) ? new \DateTime($data['receivedDate']) : new \DateTime();
        $record->setBookingDate($receivedDate);
        \App\Service\BookingOrigin::record($record, $data['receivedDate'] ?? null);
        $record->setSource("Airbnb");
        $record->setConfirmationCode($reservationCode);
        $record->setGuestName($guestName);
        $record->setListingName($listingName);
        $record->setGuests($guests ?? 0);
        $record->setCheckIn($checkIn ?? 'N/A');
        $record->setCheckOut($checkOut ?? 'N/A');
        if ($booking && !$this->bookingProcessor->canEnrichLegacy($booking, $record)) {
            return new JsonResponse(['error' => 'Unsafe calendar placeholder'], 409);
        }

        try {
            $financials = $payoutCorrector->parse($body);
        } catch (\InvalidArgumentException $e) {
            return new JsonResponse(['error' => $e->getMessage()], 422);
        }

        $record->setPayout($financials['payout']);
        $record->setCleaningFee($financials['cleaningFee']);
        $record->setRoomFee($financials['roomFee']);

        $em->persist($record);
        $em->flush(); // Save to DB so it's available to parse


        $em->flush();

        return new JsonResponse(['success' => true, 'code' => $reservationCode]);
    }
}

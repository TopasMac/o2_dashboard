<?php

namespace App\Controller\Api;

use App\Service\UnitListService;
use App\Service\UnitDetailsService;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\HttpFoundation\Response;
use App\Entity\Unit;
use App\Entity\Client;
use App\Entity\Condo;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Routing\Annotation\Route;
use Symfony\Component\Security\Http\Attribute\IsGranted;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;

use App\Service\ICal\{AirbnbListingId, UnitSyncReceipt};

class UnitsController extends AbstractController
{
    #[Route('/api/unit-list', name: 'api_units_list', methods: ['GET'])]
    #[IsGranted('ROLE_EMPLOYEE')]
    public function getUnitList(Request $request, UnitListService $unitListService): JsonResponse
    {
        // Collect filters directly from the query string
        $filters = $request->query->all();

        // Default behavior: if no explicit status/lifecycle filter is provided,
        // return only Active units (Onboarding and Inactive excluded).
        // Frontend can keep the Status dropdown unselected by not sending any status.
        $hasStatusFilter = array_key_exists('status', $filters) && trim((string)$filters['status']) !== '';
        $hasLifecycle    = array_key_exists('lifecycle', $filters) && trim((string)$filters['lifecycle']) !== '';
        $hasActiveOnly   = array_key_exists('activeOnly', $filters) && trim((string)$filters['activeOnly']) !== '';
        if (!$hasStatusFilter && !$hasLifecycle && !$hasActiveOnly) {
            $filters['lifecycle'] = 'active';
        }

        // Fetch rows from service
        $rows = $unitListService->getUnitList($filters);
        if (!$this->isGranted('ROLE_ADMIN')) {
            $rows = UnitListService::operationalRows($rows);
        }

        // Optional: support `fields` param to return only selected columns
        $requested = $request->query->get('fields');
        if ($requested) {
            $requested = array_filter(array_map('trim', explode(',', $requested)));
            if (!empty($requested)) {
                $allowed = [
                    'id', 'unit_name', 'status', 'client_id', 'date_started', 'type', 'city', 'condo_id',
                    'listing_name', 'private_ical_enabled',
                    'cleaning_fee', 'linens_fee', 'host_type', 'payment_type',
                    'cfe', 'internet', 'water', 'hoa', 'client_name', 'cc_email',
                    'pax', 'baths', 'beds',
                ];
                $fields = array_values(array_intersect($requested, $allowed));
                if (!empty($fields)) {
                    $rows = array_map(function(array $r) use ($fields) {
                        $out = [];
                        foreach ($fields as $f) {
                            if (array_key_exists($f, $r)) {
                                $out[$f] = $r[$f];
                            }
                        }
                        return $out;
                    }, $rows);
                }
            }
        }

        return $this->json($rows, 200, self::PRIVATE_HEADERS);
    }

    private const PRIVATE_HEADERS = ['Cache-Control'=>'private, no-store'];
    private const OVERVIEW_FIELDS = [
        'id', 'unit_name', 'status', 'client_name', 'date_started', 'type', 'city',
        'condo_name', 'unit_number', 'unit_floor', 'beds', 'baths', 'pax', 'parking',
    ];
    private const ACCESS_FIELDS = ['access_code', 'backup_lockbox', 'door_code', 'wifi_password'];

    #[Route('/api/unit-details/{id}/overview', name: 'api_unit_overview', methods: ['GET'])]
    #[IsGranted('ROLE_ADMIN')]
    public function getUnitOverview(int $id, UnitDetailsService $details): JsonResponse
    {
        return new JsonResponse(array_intersect_key($details->getDetails($id), array_flip(self::OVERVIEW_FIELDS)), 200, self::PRIVATE_HEADERS);
    }

    #[Route('/api/unit-details/{id}/admin-overview', name: 'api_unit_admin_overview', methods: ['GET'], condition: "service('property_dashboard').enabled()")]
    #[IsGranted('ROLE_ADMIN')]
    public function getAdminOverview(int $id, UnitDetailsService $details, EntityManagerInterface $em): JsonResponse
    {
        $row = $details->getDetails($id);
        $summary = array_intersect_key($row, array_flip([...self::OVERVIEW_FIELDS,
            'airbnb_link', 'airbnb_id',
            'date_ended', 'host_type', 'airbnb_pay_route', 'payment_type', 'cleaning_fee', 'linens_fee', 'cc_email',
            'access_type', 'wifi_name', 'notes', 'cfe', 'internet', 'water', 'hoa',
        ]));
        $feed = trim($row['airbnb_ical'] ?? '');
        $summary['calendar_sync'] = [
            'enabled'=>$row['private_ical_enabled'] ?? false,
            'configured'=>$feed !== '',
            'last_success'=>(new UnitSyncReceipt())->lastSuccess($id, $feed),
        ];
        if (!empty($row['cfe'])) {
            $summary += array_intersect_key($row, array_flip([
                'cfe_name', 'cfe_reference', 'cfe_period', 'cfe_payment_day', 'cfe_starting_month',
            ]));
        }
        if (!empty($row['hoa'])) {
            $condo = isset($row['condo_id']) ? $em->find(Condo::class, $row['condo_id']) : null;
            $summary['hoa_amount'] = $row['hoa_amount'] ?? null;
            $summary['hoa_bank'] = $condo?->getHoaBank();
            $summary['hoa_account_name'] = $condo?->getHoaAccountName();
            $summary['hoa_account_nr'] = $condo?->getHoaAccountNr();
        }
        if (!empty($row['internet'])) {
            $summary += array_intersect_key($row, array_flip([
                'internet_isp', 'internet_reference', 'internet_cost', 'internet_deadline', 'internet_pago',
            ]));
        }
        if (!empty($row['water'])) {
            $summary += array_intersect_key($row, array_flip(['water_reference', 'water_deadline']));
        }
        foreach (self::ACCESS_FIELDS as $field) {
            $summary['available'][$field] = ($row[$field] ?? '') !== '';
        }

        return new JsonResponse($summary, 200, ['Cache-Control'=>'private, no-store']);
    }

    #[Route('/api/unit-details/{id}/access/{field}', name: 'api_unit_admin_access', methods: ['GET'], env: 'dev')]
    #[IsGranted('ROLE_ADMIN')]
    public function getUnitAccess(int $id, string $field, UnitDetailsService $details): JsonResponse
    {
        if (!in_array($field, self::ACCESS_FIELDS, true)) {
            throw $this->createNotFoundException();
        }
        return new JsonResponse(['value'=>$details->getDetails($id)[$field] ?? null], 200, ['Cache-Control'=>'private, no-store']);
    }

    #[Route('/api/unit-details/{id}', name: 'api_unit_details', methods: ['GET'])]
    #[IsGranted('ROLE_ADMIN')]
    public function getUnitDetails(int $id, UnitDetailsService $unitDetailsService): JsonResponse
    {
        $fields = ['id','unit_name','type','condo_id','condo_name','unit_number','unit_floor',
            'access_type','access_code','parking','wifi_name','wifi_password','notes','city','door_code','condo_google_maps'];
        return new JsonResponse(array_intersect_key($unitDetailsService->getDetails($id), array_flip($fields)), 200, self::PRIVATE_HEADERS);
    }

    #[Route('/api/admin/units/{id}/edit', name: 'api_unit_edit_data', methods: ['GET'])]
    #[IsGranted('ROLE_ADMIN')]
    public function editData(int $id, UnitDetailsService $details): JsonResponse
    {
        $fields = [...self::OVERVIEW_FIELDS, ...self::CARD_FIELDS['identity'], ...self::CARD_FIELDS['management'],
            ...self::CARD_FIELDS['access'], ...self::CARD_FIELDS['services'], 'door_code', 'bed_config', 'notes', 'configurationManaged', 'parkingManaged',
            'listing_name', 'airbnb_link', 'airbnb_ical', 'airbnb_email', 'airbnb_id', 'airbnb_pay_route',
            'private_ical_enabled', 'host_type', 'seo_short_description'];
        return new JsonResponse(array_intersect_key($details->getDetails($id), array_flip($fields)), 200, self::PRIVATE_HEADERS);
    }

    #[Route('/api/admin/units/{id}/calendar-link', name: 'api_unit_calendar_link', methods: ['GET'])]
    #[IsGranted('ROLE_ADMIN')]
    public function calendarLink(int $id, UnitDetailsService $details): JsonResponse
    {
        $row = $details->getDetails($id);
        if (empty($row['private_ical_enabled']) || empty($row['ical_export_token'])) {
            return new JsonResponse(['error'=>'Private calendar unavailable.'], 404, self::PRIVATE_HEADERS);
        }
        return new JsonResponse(['path'=>'/ical/export/unit/'.$id.'.ics?token='.rawurlencode($row['ical_export_token'])],
            200, self::PRIVATE_HEADERS);
    }

    #[Route('/api/units', name: 'api_units_create', methods: ['POST'])]
    #[IsGranted('ROLE_ADMIN')]
    public function createUnit(
        Request $request,
        EntityManagerInterface $em
    ): JsonResponse
    {
        $data = json_decode($request->getContent() ?: '[]', true);
        if (!is_array($data)) {
            return $this->json(['error' => 'invalid_json'], Response::HTTP_BAD_REQUEST);
        }

        $unit = new Unit();

        if ($error = $this->resolveListingId($unit, $data)) {
            return $error;
        }

        // Required / basic fields
        $unit->setUnitName(trim((string)($data['unit_name'] ?? '')));
        $unit->setStatus((string)($data['status'] ?? ''));
        // If unit is created as Inactive, auto-set dateEnded and disable private iCal
        if (strtolower((string)$unit->getStatus()) === 'inactive') {
            if (method_exists($unit, 'setDateEnded')) {
                $unit->setDateEnded(new \DateTimeImmutable());
            }
            if (method_exists($unit, 'setPrivateIcalEnabled')) {
                $unit->setPrivateIcalEnabled(false);
            }
        }
        $unit->setCity((string)($data['city'] ?? ''));
        $unit->setType((string)($data['type'] ?? ''));
        $unit->setListingName((string)($data['listing_name'] ?? ''));
        $airbnbLink = $data['airbnb_link'] ?? null;
        $unit->setAirbnbLink(($airbnbLink === '' || $airbnbLink === null) ? null : (string)$airbnbLink);
        $unit->setHostType((string)($data['host_type'] ?? ''));
        $unit->setPaymentType((string)($data['payment_type'] ?? ''));

        // Number helpers
        $nf = static fn($v) => ($v === '' || $v === null) ? null : (is_numeric($v) ? 0 + $v : null);
        $ni = static fn($v) => ($v === '' || $v === null) ? null : ((is_numeric($v)) ? (int)$v : null);

        if ($error = $this->assignRelations($unit, $data, $em)) {
            return $error;
        }

        // Dates
        if (!empty($data['date_started'])) {
            try { $unit->setDateStarted(new \DateTimeImmutable($data['date_started'])); } catch (\Throwable $e) {}
        }
        $unit->setInternetDeadline($ni($data['internet_deadline'] ?? null));
        $unit->setWaterDeadline($ni($data['water_deadline'] ?? null));

        // Numbers (nullable)
        $unit->setCleaningFee($nf($data['cleaning_fee'] ?? null));
        $unit->setLinensFee($nf($data['linens_fee'] ?? null));
        $unit->setHoaAmount($nf($data['hoa_amount'] ?? null));
        $unit->setInternetCost($nf($data['internet_cost'] ?? null));
        $internetPago = $data['internet_pago'] ?? null;
        $unit->setInternetPago(($internetPago === '' || $internetPago === null) ? null : (preg_match('/^\d+$/', (string)$internetPago) ? (string)$internetPago : null));
        $unit->setPax($ni($data['pax'] ?? null));
        $unit->setBaths($ni($data['baths'] ?? null));
        $unit->setBeds($ni($data['beds'] ?? null));

        // Bed configuration (JSON array of {type,count})
        if (array_key_exists('bed_config', $data)) {
            $bc = $data['bed_config'];
            $unit->setBedConfig(is_array($bc) ? $bc : null);
        }

        // Strings (nullable)
        $ns = static fn($v) => ($v === '' || $v === null) ? null : (string)$v; // nullable string
        $unit->setUnitNumber($ns($data['unit_number'] ?? null));
        $unit->setUnitFloor($ns($data['unit_floor'] ?? null));
        $unit->setAccessType($ns($data['access_type'] ?? null));
        $unit->setAccessCode($ns($data['access_code'] ?? null));
        $unit->setBackupLockbox($ns($data['backup_lockbox'] ?? null));
        $unit->setWifiName($ns($data['wifi_name'] ?? null));
        $unit->setWifiPassword($ns($data['wifi_password'] ?? null));
        $unit->setParking($ns($data['parking'] ?? null));
        $unit->setNotes($ns($data['notes'] ?? null));
        $unit->setSeoShortDescription($ns($data['seo_short_description'] ?? null));
        $unit->setAirbnbEmail($ns($data['airbnb_email'] ?? null));
        $unit->setAirbnbPass($ns($data['airbnb_pass'] ?? null));
        $unit->setAirbnbId($ns($data['airbnb_id'] ?? null));
        $unit->setAirbnbIcal($ns($data['airbnb_ical'] ?? null));
        $unit->setAirbnbPayRoute($ns($data['airbnb_pay_route'] ?? null));
        $unit->setCfeReference($ns($data['cfe_reference'] ?? null));
        $unit->setCfeName($ns($data['cfe_name'] ?? null));
        $unit->setCfePeriod($ns($data['cfe_period'] ?? null));
        $unit->setCfePaymentDay($ni($data['cfe_payment_day'] ?? null));
        $unit->setCfeStartingMonth($ni($data['cfe_starting_month'] ?? null));
        $unit->setInternetIsp($ns($data['internet_isp'] ?? null));
        $unit->setInternetReference($ns($data['internet_reference'] ?? null));
        $unit->setWaterReference($ns($data['water_reference'] ?? null));
        $unit->setCcEmail($ns($data['cc_email'] ?? null));

        // --- Auto-generate iCal export token on creation (except for status Alor)
        if (method_exists($unit, 'getStatus') && method_exists($unit, 'setIcalExportToken')) {
            $status = strtolower((string)$unit->getStatus());
            if ($status !== 'alor') {
                $currentToken = method_exists($unit, 'getIcalExportToken') ? (string)($unit->getIcalExportToken() ?? '') : '';
                if ($currentToken === '') {
                    try {
                        $unit->setIcalExportToken(bin2hex(random_bytes(16))); // 32 hex chars
                    } catch (\Throwable $e) {
                        // Fallback if random_bytes unavailable
                        $unit->setIcalExportToken(substr(hash('sha256', uniqid('', true)), 0, 32));
                    }
                }
            }
        }

        // Private iCal enabled: default to true when status = Active, unless explicitly provided
        $providedPie = array_key_exists('private_ical_enabled', $data) ? $data['private_ical_enabled'] : null;
        $pieVal = ($providedPie !== null)
            ? (($providedPie === 'yes' || $providedPie === '1' || $providedPie === 1 || $providedPie === 'true' || $providedPie === true) ? true : (($providedPie === 'no' || $providedPie === '0' || $providedPie === 0 || $providedPie === 'false' || $providedPie === false) ? false : null))
            : (strtolower((string)$unit->getStatus()) === 'active');

        // If status is Inactive, private iCal must be disabled regardless of provided value
        if (strtolower((string)$unit->getStatus()) === 'inactive') {
            $pieVal = false;
        }
        if ($pieVal !== null && method_exists($unit, 'setPrivateIcalEnabled')) {
            $unit->setPrivateIcalEnabled($pieVal);
        }

        // Booleans (accept yes/no, true/false, 1/0)
        $b = static fn($v) => is_bool($v) ? $v : (($v === 'yes' || $v === '1' || $v === 1 || $v === 'true') ? true : (($v === 'no' || $v === '0' || $v === 0 || $v === 'false') ? false : null));
        if (($tmp = $b($data['cfe'] ?? null)) !== null) { $unit->setCfe($tmp); }
        if (($tmp = $b($data['internet'] ?? null)) !== null) { $unit->setInternet($tmp); }
        if (($tmp = $b($data['water'] ?? null)) !== null) { $unit->setWater($tmp); }
        if (($tmp = $b($data['hoa'] ?? null)) !== null) { $unit->setHoa($tmp); }

        $em->persist($unit);
        $em->flush();

        return $this->json(['id' => $unit->getId()], Response::HTTP_CREATED);
    }

    private const CARD_FIELDS = [
        'identity' => ['unit_name','condo_id','city','unit_number','unit_floor','status'],
        'setup' => ['private_ical_enabled','airbnb_ical','airbnb_link'],
        'management' => ['client_id','date_started','host_type','airbnb_pay_route','payment_type','cleaning_fee','linens_fee','cc_email'],
        'access' => ['access_type','access_code','backup_lockbox','wifi_name','wifi_password'],
        'services' => [
            'cfe','cfe_name','cfe_reference','cfe_period','cfe_payment_day','cfe_starting_month',
            'hoa','hoa_amount','internet','internet_isp','internet_reference','internet_cost',
            'internet_deadline','internet_pago','water','water_reference','water_deadline',
        ],
    ];

    #[Route('/api/unit-details/{id}/cards/{card}', name: 'api_unit_admin_card', methods: ['GET','PATCH'], condition: "service('property_dashboard').enabled()")]
    #[IsGranted('ROLE_ADMIN')]
    public function unitCard(int $id, string $card, Request $request, UnitDetailsService $details, EntityManagerInterface $em): JsonResponse
    {
        $fields = self::CARD_FIELDS[$card] ?? throw $this->createNotFoundException();
        // This credential is only needed by the dedicated admin access card.
        if ($card === 'access') $fields[] = 'common_area_code';
        if ($request->isMethod('GET')) {
            $extra = match ($card) {
                'setup' => ['airbnb_id','status','date_ended'],
                'identity' => ['id','condo_name'],
                'management' => ['client_name','date_ended'],
                'access' => ['door_code'],
                default => [],
            };
            $row = array_intersect_key($details->getDetails($id), array_flip([...$fields, ...$extra]));
            if ($card === 'setup') {
                $row['last_success'] = (new UnitSyncReceipt())->lastSuccess($id, $row['airbnb_ical']);
                $row['export_ready'] = $row['private_ical_enabled'] && !empty($em->find(Unit::class, $id)?->getIcalExportToken());
            }
            return new JsonResponse($row, 200, ['Cache-Control'=>'private, no-store']);
        }

        $data = $request->toArray();
        if (!$data || array_diff(array_keys($data), $fields)) {
            return new JsonResponse(['error'=>'Invalid fields for this section.'], 400);
        }
        foreach ($data as $key=>$value) {
            $valid = match ($key) {
                'host_type' => in_array($value, ['Host','Co-Host'], true),
                'airbnb_pay_route' => in_array($value, ['Espiral','Santander','Client'], true),
                'private_ical_enabled' => is_bool($value),
                'airbnb_ical' => is_string($value) && ($value === '' || (strlen($value) <= 255
                    && filter_var($value, FILTER_VALIDATE_URL) && AirbnbListingId::fromCalendar($value) !== null)),
                'airbnb_link' => is_string($value) && ($value === '' || (strlen($value) <= 512
                    && filter_var($value, FILTER_VALIDATE_URL)
                    && preg_match('~^https://(?:www\.)?airbnb\.(?:com|co\.uk|com\.mx|ca|de|fr|es|it|com\.au)/(?:rooms/[1-9][0-9]{0,63}|h/[a-z0-9_-]+)/?(?:[?#]|$)~i', $value))),
                'client_id', 'condo_id' => $value === null || (is_int($value) && $value > 0),
                'common_area_code' => $value === null || (is_string($value) && mb_strlen($value) <= 255),
                'city' => $value === null || is_string($value),
                'unit_name' => is_string($value) && trim($value) !== '',
                'status' => in_array($value, ['Active','Onboarding','Alor','Inactive'], true),
                'date_started' => $value === null || (is_string($value) && preg_match('/^([0-9]{4})-([0-9]{2})-([0-9]{2})$/D', $value, $date)
                    && checkdate((int)$date[2], (int)$date[3], (int)$date[1])),
                'cfe','hoa','internet','water' => is_bool($value),
                'cleaning_fee','linens_fee','internet_cost','hoa_amount' => $value === null || (is_numeric($value) && $value >= 0),
                'cfe_payment_day','internet_deadline','water_deadline','cfe_starting_month' => $value === null ||
                    (is_int($value) && $value >= 1 && $value <= ($key === 'cfe_starting_month' ? 12 : 31)),
                'internet_pago' => $value === '' || (is_string($value) && ctype_digit($value)),
                default => is_string($value),
            };
            if (!$valid) {
                return new JsonResponse(['error'=>'Check the selected field values.'], 400);
            }
        }
        if ($card === 'setup' || isset($data['airbnb_pay_route'])) {
            $unit = $em->find(Unit::class, $id) ?? throw $this->createNotFoundException();
            if (isset($data['airbnb_pay_route']) && ($data['payment_type'] ?? $unit->getPaymentType()) === 'CLIENT'
                && $data['airbnb_pay_route'] !== 'Client') {
                return new JsonResponse(['error'=>'Client payments require the Client route.'], 400);
            }
        }
        return $this->applyUnitChanges($id, $data, $em);
    }

    #[Route('/api/admin/units/{id}/edit', name: 'api_unit_edit_save', methods: ['PATCH'])]
    #[Route('/api/units/{id}', name: 'api_units_update', methods: ['PATCH'])]
    #[IsGranted('ROLE_ADMIN')]
    public function updateUnit(
        int $id,
        Request $request,
        EntityManagerInterface $em
    ): JsonResponse
    {
        $data = json_decode($request->getContent() ?: '[]', true);
        if (!is_array($data)) {
            return $this->json(['error' => 'invalid_json'], Response::HTTP_BAD_REQUEST);
        }
        if (array_key_exists('common_area_code', $data)) {
            return new JsonResponse(['error'=>'Use the Access & Connectivity card.'], 400);
        }
        // Older drawers default missing private fields to empty values after a server upgrade.
        if ($request->attributes->get('_route') === 'api_units_update'
            && array_key_exists('bed_config', $data) && array_key_exists('private_ical_enabled', $data)) {
            return $this->json(['error' => 'reload_unit_editor'], Response::HTTP_CONFLICT);
        }
        return $this->applyUnitChanges($id, $data, $em);
    }

    private function assignRelations(Unit $unit, array $data, EntityManagerInterface $em): ?JsonResponse
    {
        $resolved = [];
        foreach (['client_id'=>Client::class, 'condo_id'=>Condo::class] as $key=>$entity) {
            if (!array_key_exists($key, $data)) continue;
            $id = $data[$key];
            if ($id === null || $id === '') {
                $resolved[$key] = null;
                continue;
            }
            if ((!is_int($id) && !is_string($id)) || !ctype_digit((string)$id) || (int)$id < 1
                || !($resolved[$key] = $em->find($entity, (int)$id))) {
                return new JsonResponse(['error'=>'Choose an existing client or condominium.'], 400);
            }
        }
        $changeCondo = array_key_exists('condo_id', $resolved);
        $condo = $changeCondo ? $resolved['condo_id'] : $unit->getCondo();
        $city = $data['city'] ?? null;
        $editCity = !$condo && $city !== null && $city !== '';
        if ($editCity && !in_array($city, ['Playa del Carmen', 'Tulum'], true)) {
            return new JsonResponse(['error'=>'Choose an operational city.'], 400);
        }
        if (array_key_exists('client_id', $resolved)) {
            $unit->setClient($resolved['client_id']);
        }
        if ($changeCondo) {
            $unit->setCondo($condo);
            if ($condo) {
                $unit->setCity($condo->getCity());
            }
        }
        // Detaching alone retains the persisted city, even for older forms sending an empty value.
        if ($editCity) {
            $unit->setCity($city);
        }
        return null;
    }

    private function resolveListingId(Unit $unit, array &$data): ?JsonResponse
    {
        if (!array_key_exists('airbnb_link', $data) && !array_key_exists('airbnb_ical', $data)) {
            return null;
        }
        $sources = $data + ['airbnb_link'=>$unit->getAirbnbLink(), 'airbnb_ical'=>$unit->getAirbnbIcal()];
        $url = $sources['airbnb_link'];
        $feed = $sources['airbnb_ical'];
        if (($url !== null && !is_string($url)) || ($feed !== null && !is_string($feed))) {
            return new JsonResponse(['error'=>'Invalid Airbnb URL.'], 400);
        }
        $roomId = AirbnbListingId::fromListing($url);
        $feedId = AirbnbListingId::fromCalendar($feed);
        if ($roomId && $feedId && $roomId !== $feedId) {
            return new JsonResponse(['error'=>'Listing URL and calendar must refer to the same listing.'], 400);
        }
        $derived = $feedId ?? $roomId;
        // Clear only IDs previously derived from a removed source. Keep legacy standalone IDs.
        $previous = AirbnbListingId::fromCalendar($unit->getAirbnbIcal())
            ?? AirbnbListingId::fromListing($unit->getAirbnbLink());
        if ($derived !== null || ($previous !== null && $previous === $unit->getAirbnbId())) {
            $data['airbnb_id'] = $derived;
        }

        return null;
    }

    private function applyUnitChanges(int $id, array $data, EntityManagerInterface $em): JsonResponse
    {
        $unit = $em->getRepository(Unit::class)->find($id);
        if (!$unit) {
            return $this->json(['error' => 'not_found'], Response::HTTP_NOT_FOUND);
        }

        if ($error = $this->resolveListingId($unit, $data)) {
            return $error;
        }

        if (!$unit->allowsLegacyLayoutChanges(array_keys($data))) {
            return new JsonResponse(['error'=>'Layout or parking is managed in Configuration or Condo Amenities. Reload the unit.'], 409);
        }
        $status = $data['status'] ?? $unit->getStatus();
        $transition = $status !== $unit->getStatus();
        if (array_key_exists('status', $data) && !in_array($data['status'], ['Active','Onboarding','Inactive','Alor'], true)) {
            return new JsonResponse(['error'=>'Choose a valid status.'], 400);
        }
        if ($transition && $status !== 'Inactive' && $unit->getDateEnded()) {
            return new JsonResponse(['error'=>'Management has ended. Review the previous term before changing status.'], 409);
        }
        if (isset($data['payment_type']) && $data['payment_type'] !== $unit->getPaymentType()) {
            if (!in_array($data['payment_type'], ['OWNERS2','CLIENT',''], true)) {
                return new JsonResponse(['error'=>'Choose a valid payment type.'], 400);
            }
            if ($data['payment_type'] === 'CLIENT') {
                $data['airbnb_pay_route'] = 'Client';
            }
        }

        // Helpers
        $setIfHas = function(string $key, callable $setter) use ($data) {
            if (array_key_exists($key, $data)) { $setter($data[$key]); }
        };
        $toBool = static fn($v) => is_bool($v) ? $v : (($v === 'yes' || $v === '1' || $v === 1 || $v === 'true') ? true : (($v === 'no' || $v === '0' || $v === 0 || $v === 'false') ? false : null));
        $toNum  = static fn($v) => ($v === '' || $v === null) ? null : (is_numeric($v) ? 0 + $v : null);

        $feed = $toBool($data['private_ical_enabled'] ?? null);
        $inactive = strtolower((string)$status) === 'inactive';
        if ($feed && !$transition && ($inactive || $unit->getDateEnded())) {
            return new JsonResponse(['error'=>'Private iCal is unavailable for ended management.'], 409);
        }
        if ($error = $this->assignRelations($unit, $data, $em)) {
            return $error;
        }
        $setIfHas('unit_name', fn($v) => $unit->setUnitName(trim((string)$v)));
        if ($transition) {
            $unit->setStatus($status);
            if ($inactive && !$unit->getDateEnded()) {
                $unit->setDateEnded(new \DateTimeImmutable());
            }
        }
        if ($inactive && ($transition || $feed !== null)) {
            $unit->setPrivateIcalEnabled(false);
        } elseif ($feed !== null) {
            $unit->setPrivateIcalEnabled($feed);
        }
        $setIfHas('type', fn($v) => $unit->setType((string)$v));
        $setIfHas('listing_name', fn($v) => $unit->setListingName((string)$v));
        $setIfHas('airbnb_link', fn($v) => $unit->setAirbnbLink(($v === '' || $v === null) ? null : trim((string)$v)));
        $setIfHas('host_type', fn($v) => $unit->setHostType((string)$v));
        $setIfHas('payment_type', fn($v) => $unit->setPaymentType((string)$v));
        $setIfHas('unit_number', fn($v) => $unit->setUnitNumber((string)$v));
        $setIfHas('unit_floor', fn($v) => $unit->setUnitFloor((string)$v));
        $setIfHas('access_type', fn($v) => $unit->setAccessType((string)$v));
        $setIfHas('access_code', fn($v) => $unit->setAccessCode((string)$v));
        $setIfHas('common_area_code', fn($v) => $unit->setCommonAreaCode($v));
        $setIfHas('backup_lockbox', fn($v) => $unit->setBackupLockbox((string)$v));
        $setIfHas('wifi_name', fn($v) => $unit->setWifiName((string)$v));
        $setIfHas('wifi_password', fn($v) => $unit->setWifiPassword((string)$v));
        $setIfHas('parking', fn($v) => $unit->setParking((string)$v));
        $setIfHas('notes', fn($v) => $unit->setNotes((string)$v));
        $setIfHas('seo_short_description', fn($v) => $unit->setSeoShortDescription((string)$v));
        $setIfHas('airbnb_email', fn($v) => $unit->setAirbnbEmail((string)$v));
        if (is_string($data['airbnb_pass'] ?? null) && trim($data['airbnb_pass']) !== '') {
            $unit->setAirbnbPass($data['airbnb_pass']);
        }
        $setIfHas('airbnb_pay_route', fn($v) => $unit->setAirbnbPayRoute(($v === '' || $v === null) ? null : (string)$v));
        $setIfHas('cfe_reference', fn($v) => $unit->setCfeReference((string)$v));
        $setIfHas('cfe_name', fn($v) => $unit->setCfeName((string)$v));
        $setIfHas('cfe_period', fn($v) => $unit->setCfePeriod((string)$v));
        $setIfHas('cfe_payment_day', fn($v) => $unit->setCfePaymentDay(($v === '' || $v === null) ? null : (is_numeric($v) ? (int)$v : null)));
        $setIfHas('cfe_starting_month', fn($v) => $unit->setCfeStartingMonth(($v === '' || $v === null) ? null : (is_numeric($v) ? (int)$v : null)));
        $setIfHas('internet_isp', fn($v) => $unit->setInternetIsp((string)$v));
        $setIfHas('internet_reference', fn($v) => $unit->setInternetReference((string)$v));
        $setIfHas('water_reference', fn($v) => $unit->setWaterReference((string)$v));
        $setIfHas('cc_email', fn($v) => $unit->setCcEmail(($v === '' || $v === null) ? null : trim((string)$v)));

        // iCal fields
        $setIfHas('airbnb_ical', fn($v) => $unit->setAirbnbIcal(($v === '' || $v === null) ? null : (string)$v));
        $setIfHas('airbnb_id', fn($v) => $unit->setAirbnbId(($v === '' || $v === null) ? null : (string)$v));

        // Dates
        $setIfHas('date_started', fn($v) => !empty($v) ? $unit->setDateStarted(new \DateTimeImmutable((string)$v)) : $unit->setDateStarted(null));
        $setIfHas('internet_deadline', fn($v) => $unit->setInternetDeadline(($v === '' || $v === null) ? null : (is_numeric($v) ? (int)$v : null)));
        $setIfHas('water_deadline', fn($v) => $unit->setWaterDeadline(($v === '' || $v === null) ? null : (is_numeric($v) ? (int)$v : null)));

        // Numbers (nullable)
        $setIfHas('cleaning_fee', fn($v) => $unit->setCleaningFee($toNum($v)));
        $setIfHas('linens_fee', fn($v) => $unit->setLinensFee($toNum($v)));
        $setIfHas('hoa_amount', fn($v) => $unit->setHoaAmount($toNum($v)));
        $setIfHas('internet_cost', fn($v) => $unit->setInternetCost($toNum($v)));
        $setIfHas('internet_pago', fn($v) => $unit->setInternetPago(($v === '' || $v === null) ? null : (preg_match('/^\d+$/', (string)$v) ? (string)$v : null)));
        $setIfHas('pax', fn($v) => $unit->setPax(($v === '' || $v === null) ? null : (is_numeric($v) ? (int)$v : null)));
        $setIfHas('baths', fn($v) => $unit->setBaths(($v === '' || $v === null) ? null : (is_numeric($v) ? (int)$v : null)));
        $setIfHas('beds', fn($v) => $unit->setBeds(($v === '' || $v === null) ? null : (is_numeric($v) ? (int)$v : null)));
        $setIfHas('bed_config', fn($v) => $unit->setBedConfig(is_array($v) ? $v : null));

        // Booleans
        $setIfHas('cfe', fn($v) => ($tmp = $toBool($v)) !== null ? $unit->setCfe($tmp) : null);
        $setIfHas('internet', fn($v) => ($tmp = $toBool($v)) !== null ? $unit->setInternet($tmp) : null);
        $setIfHas('water', fn($v) => ($tmp = $toBool($v)) !== null ? $unit->setWater($tmp) : null);
        $setIfHas('hoa', fn($v) => ($tmp = $toBool($v)) !== null ? $unit->setHoa($tmp) : null);

        $em->flush();

        return $this->json(['id' => $unit->getId()], Response::HTTP_OK);
    }

    #[Route('/api/units/{id}', name: 'api_units_delete', methods: ['DELETE'])]
    #[IsGranted('ROLE_ADMIN')]
    public function deleteUnit(int $id, EntityManagerInterface $em): JsonResponse
    {
        $unit = $em->getRepository(Unit::class)->find($id);
        if (!$unit) {
            return $this->json(['error' => 'not_found'], Response::HTTP_NOT_FOUND);
        }
        $em->remove($unit);
        $em->flush();
        return $this->json(null, Response::HTTP_NO_CONTENT);
    }
    #[Route('/api/units/options', name: 'api_units_options', methods: ['GET'], priority: 100)]
    #[IsGranted('ROLE_EMPLOYEE')]
    public function getUnitOptions(Request $request, EntityManagerInterface $em): JsonResponse
    {
        // Optional lightweight filters (e.g., by city or text search)
        $requestedCity = trim((string)($request->query->get('city') ?? ''));
        $q             = trim((string)($request->query->get('q') ?? ''));

        // Determine visibility rules based on current session user
        $user = $this->getUser();
        $employee = null;
        if ($user && method_exists($user, 'getEmployee')) {
            $employee = $user->getEmployee();
        }

        $employeeCity = '';
        if ($employee && method_exists($employee, 'getCity')) {
            $employeeCity = (string)($employee->getCity() ?? '');
        }

        $isPrivileged = $this->isGranted('ROLE_ADMIN') || $this->isGranted('ROLE_MANAGER') || (strtolower($employeeCity) === 'general');

        // Admin/Manager (or employee city = General) should see both Playa del Carmen + Tulum
        // Others should see only their employee city
        $defaultAllowedCities = ['Playa del Carmen', 'Tulum'];

        $qb = $em->getRepository(Unit::class)->createQueryBuilder('u')
            ->select('u.id AS id, u.unitName AS unit_name, u.city AS city')
            // Active only
            ->andWhere('LOWER(u.status) = :active')
            ->setParameter('active', 'active')
            // Keep legacy safety: exclude ended units
            ->andWhere('u.dateEnded IS NULL')
            ->orderBy('u.unitName', 'ASC');

        if ($isPrivileged) {
            // Restrict to the two operational cities
            $qb->andWhere('u.city IN (:cities)')->setParameter('cities', $defaultAllowedCities);

            // If an explicit city was requested and it's one of the allowed cities, filter further
            if ($requestedCity !== '' && in_array($requestedCity, $defaultAllowedCities, true)) {
                $qb->andWhere('u.city = :city')->setParameter('city', $requestedCity);
            }
        } else {
            // Non-privileged users: force employee city filter (ignore requested city)
            if ($employeeCity !== '') {
                $qb->andWhere('u.city = :city')->setParameter('city', $employeeCity);
            } else {
                // If we cannot determine employee city, return empty list rather than over-exposing.
                return $this->json([]);
            }
        }

        if ($q !== '') {
            $qb->andWhere('LOWER(u.unitName) LIKE :q')->setParameter('q', '%' . strtolower($q) . '%');
        }

        $rows = $qb->getQuery()->getArrayResult();
        return $this->json($rows, 200, self::PRIVATE_HEADERS);
    }
}
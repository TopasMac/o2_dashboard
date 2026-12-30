<?php

namespace App\Service\PropertyPhotos;

use App\Service\Storage\PrivateFiles;
use Doctrine\ORM\EntityManagerInterface;

final class PropertyWarnings
{
    private static function incomplete(array $row, string $fields): bool
    {
        foreach (explode(' ', $fields) as $field) {
            if (trim((string) ($row[$field] ?? '')) === '') {
                return true;
            }
        }
        return false;
    }

    public function __construct(private readonly PrivateFiles $files, private readonly EntityManagerInterface $em)
    {
    }

    public function summary(string $type): array
    {
        $db = $this->files->db;
        $main = $this->em->getConnection();
        $settings = [];
        foreach ($db->fetchAllKeyValue('SELECT condo_id, settings FROM condo_amenities') as $id=>$json) {
            $settings[$id] = json_decode($json, true, 4, JSON_THROW_ON_ERROR);
        }
        $covered = [];
        $hasPhotos = [];
        foreach ($db->iterateAssociative("SELECT DISTINCT p.owner_type, p.owner_id, p.division
            FROM photos p JOIN objects o ON o.file_id=p.id AND o.variant='original' WHERE p.archived=0") as $photo) {
            $hasPhotos[$photo['owner_type']][$photo['owner_id']] = true;
            if ($photo['owner_type'] === 'condo') {
                $covered[$photo['owner_id']][$photo['division'] ?? ''] = true;
            }
        }
        $shared = [];
        foreach ($settings as $id=>$values) {
            foreach (CondoAmenities::NAMES as $key=>$area) {
                if (CondoAmenities::photoArea($area) !== $area) continue;
                if (!empty($values[$key]) && $values[$key] !== 'none' && empty($covered[$id][$area])) {
                    $shared[$id] = ($shared[$id] ?? 0) + 1;
                }
            }
        }
        $result = [];
        if ($type === 'condo') {
            $pins = array_flip($db->fetchFirstColumn('SELECT condo_id FROM condo_locations'));
            $contacts = [];
            foreach ($main->iterateAssociative('SELECT condo_name_id, department, name, phone, email FROM condo_contact') as $row) {
                if (self::incomplete($row, 'department name phone email')) {
                    $contacts[$row['condo_name_id']] = true;
                }
            }
            foreach ($main->iterateAssociative('SELECT id, condo_name, city, NULLIF(LENGTH(TRIM(door_code)),0) AS door_code, google_maps, hoa_bank,
                hoa_account_name, hoa_account_nr, hoa_due_day, hoa_email FROM condo') as $row) {
                $id = $row['id'];
                $sections = [
                    'Condo Information'=>self::incomplete($row, 'condo_name city door_code google_maps'),
                    'HOA Payments'=>self::incomplete($row, 'hoa_bank hoa_account_name hoa_account_nr hoa_due_day hoa_email'),
                    'Location'=>!isset($pins[$id]),
                    'Contacts'=>isset($contacts[$id]),
                ];
                $result[$id] = ['sections'=>array_keys(array_filter($sections)), 'areas'=>$shared[$id] ?? 0,
                    'empty'=>empty($hasPhotos['condo'][$id])];
            }
            return $result;
        }

        $layouts = $db->fetchAllKeyValue('SELECT unit_id, layout FROM unit_configuration');
        $rooms = $db->fetchAllAssociativeIndexed("SELECT r.unit_id,
            SUM(CASE WHEN r.type IN ('bedroom','studio') AND NOT EXISTS
                (SELECT 1 FROM room_bed b WHERE b.room_id=r.id) THEN 1 ELSE 0 END) AS beds,
            SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM photo_room pr JOIN photos p ON p.id=pr.photo_id
                JOIN objects o ON o.file_id=p.id AND o.variant='original'
                WHERE pr.room_id=r.id AND p.owner_type='unit' AND p.owner_id=r.unit_id AND p.archived=0)
                THEN 1 ELSE 0 END) AS missing
            FROM unit_room r WHERE r.active=1 GROUP BY r.unit_id");
        foreach ($main->iterateAssociative('SELECT u.id, u.unit_name, u.city, u.unit_number, u.unit_floor, u.status,
            u.condo_id, c.condo_name, NULLIF(LENGTH(TRIM(c.door_code)),0) AS door_code, c.hoa_bank, c.hoa_account_name, c.hoa_account_nr,
            cl.name AS client_name, u.date_started, u.date_ended, u.payment_type, u.cleaning_fee, u.linens_fee,
            u.access_type, NULLIF(LENGTH(TRIM(u.access_code)),0) AS access_code, u.wifi_name,
            NULLIF(LENGTH(TRIM(u.wifi_password)),0) AS wifi_password, u.parking,
            u.hoa, u.hoa_amount, u.cfe, u.cfe_name, u.cfe_reference, u.cfe_period, u.cfe_payment_day, u.cfe_starting_month,
            u.internet, u.internet_isp, u.internet_reference, u.internet_cost, u.internet_deadline, u.internet_pago,
            u.water, u.water_reference, u.water_deadline FROM unit u LEFT JOIN condo c ON c.id=u.condo_id
            LEFT JOIN client cl ON cl.id=u.client_id') as $row) {
            $id = $row['id'];
            $condo = $row['condo_id'];
            $layout = json_decode($layouts[$id] ?? '{}', true, 4, JSON_THROW_ON_ERROR);
            $parking = ($settings[$condo]['parking'] ?? null) === 'assigned' && !isset($layout['parking'])
                && !in_array($row['parking'], ['Assigned','Not Assigned','Yes','No'], true);
            $sections = [
                'Unit Information'=>self::incomplete($row, 'unit_name city condo_name unit_number unit_floor status'),
                'Management & Financial'=>self::incomplete($row, 'client_name date_started payment_type cleaning_fee linens_fee')
                    || ($row['status'] === 'Inactive' && !$row['date_ended']),
                'Access & Connectivity'=>self::incomplete($row, 'access_type access_code wifi_name wifi_password')
                    || ($row['condo_name'] && self::incomplete($row, 'door_code')),
                'HOA'=>$row['hoa'] && self::incomplete($row, 'hoa_amount hoa_bank hoa_account_name hoa_account_nr'),
                'CFE'=>$row['cfe'] && self::incomplete($row, 'cfe_name cfe_reference cfe_period cfe_payment_day'
                    .($row['cfe_period'] === 'BiMonthly' ? ' cfe_starting_month' : '')),
                'Internet'=>$row['internet'] && self::incomplete($row, 'internet_isp internet_reference internet_cost internet_deadline internet_pago'),
                'Water'=>$row['water'] && self::incomplete($row, 'water_reference water_deadline'),
                'Property Layout'=>$parking || (!empty($layout['dining']) && empty($layout['dining_seats']))
                    || self::incomplete($layout, 'bedroom bathroom half_bath pax cooking outdoor living dining pool rooftop office laundry'),
                'Sleeping Arrangements'=>!empty($rooms[$id]['beds']),
            ];
            $result[$id] = ['sections'=>array_keys(array_filter($sections)),
                'areas'=>(int) ($rooms[$id]['missing'] ?? 0) + ($shared[$condo] ?? 0),
                'empty'=>empty($hasPhotos['unit'][$id])];
        }
        return $result;
    }
}

<?php

declare(strict_types=1);

namespace App\Tests\Controller;

use App\Entity\User;
use App\Kernel;
use Lexik\Bundle\JWTAuthenticationBundle\Services\JWTTokenManagerInterface;
use PHPUnit\Framework\Attributes\IgnoreDeprecations;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\DependencyInjection\Loader\Configurator\ContainerConfigurator;
use Symfony\Component\Dotenv\Dotenv;
use Symfony\Component\HttpFoundation\Request;

final class AirbnbReservationImportTest extends KernelTestCase
{
    protected static function getKernelClass(): string { return ReservationTestKernel::class; }

    #[IgnoreDeprecations]
    public function testAuthenticatedImportLifecycleWithRollback(): void
    {
        if (getenv('RUN_RESERVATION_LOCAL_TEST') !== '1') {
            self::markTestSkipped('Opt-in synthetic local owners2_dev integration test; all rows rolled back.');
        }
        (new Dotenv())->bootEnv(dirname(__DIR__, 2).'/.env');
        self::assertSame('dev', $_ENV['APP_ENV']);
        self::assertSame('smtp://127.0.0.1:1025', $_ENV['MAILER_DSN']);
        self::assertTrue(in_array($_ENV['AWS_ACCESS_KEY_ID'], ['local-disabled', 'owners2-local-disabled'], true));
        self::assertTrue(in_array($_ENV['AWS_SECRET_ACCESS_KEY'], ['local-disabled', 'owners2-local-disabled'], true));
        $url = parse_url($_ENV['DATABASE_URL']);
        self::assertSame('127.0.0.1', $url['host']);
        self::assertSame(3308, $url['port']);
        self::assertSame('/owners2_dev', $url['path']);
        self::bootKernel(['environment' => 'dev']);
        $container = self::getContainer();
        $em = $container->get('doctrine')->getManager();
        $db = $em->getConnection();
        self::assertSame('owners2_dev', $db->getDatabase());
        $db->beginTransaction();
        try {
            $tokenManager = $container->get(JWTTokenManagerInterface::class);
            $tokens = [];
            foreach (['ROLE_ADMIN', 'ROLE_MANAGER', 'ROLE_POWER_AUTOMATE'] as $role) {
                $user = (new User())->setEmail(bin2hex(random_bytes(8)).'@owners2.local')
                    ->setPassword(password_hash('synthetic-local-test-password', PASSWORD_BCRYPT, ['cost' => 4]))->setRoles([$role]);
                $em->persist($user);
                $em->flush();
                $tokens[$role] = $tokenManager->create($user);
            }
            $code = 'HM'.strtoupper(bin2hex(random_bytes(4)));
            $second = \Doctrine\DBAL\DriverManager::getConnection($db->getParams());
            try {
                $lock = 'airbnb:'.$code;
                \App\Service\AirbnbReservationLock::run($db, $code, static function () use ($second, $lock): void {
                    self::assertSame(0, (int) $second->fetchOne('SELECT GET_LOCK(?, 0)', [$lock]));
                });
                self::assertSame(1, (int) $second->fetchOne('SELECT IS_FREE_LOCK(?)', [$lock]));
            } finally {
                $second->close();
            }
            $listing = '99'.random_int(1000000000000000, 9999999999999999);
            $unit = (new \App\Entity\Unit())->setListingName('Listing '.$code)->setUnitName('Test_'.$code)->setStatus('Active')
                ->setAirbnbId($listing)->setCity('Tulum')->setPaymentType('OWNERS2');
            $em->persist($unit);
            $em->flush();
            $payload = ['confirmation_code' => $code, 'listing_id' => $listing]
                + \App\Tests\Service\AirbnbReservationInputTest::payload();
            $send = static function (?string $token, mixed $body, string $contentType = 'application/json', bool $raw = false) {
                $server = ['CONTENT_TYPE' => $contentType, 'HTTP_ACCEPT' => 'application/json'];
                if ($token) $server['HTTP_AUTHORIZATION'] = 'Bearer '.$token;
                return self::$kernel->handle(Request::create('/api/airbnb-reservations/import', 'POST', [], [], [], $server, $raw ? $body : json_encode($body)));
            };
            $request = static function (?string $token, mixed $body, int $status, string $contentType = 'application/json', bool $raw = false) use ($send): array {
                $response = $send($token, $body, $contentType, $raw);
                self::assertSame($status, $response->getStatusCode(), $response->getContent());
                return json_decode($response->getContent(), true, flags: JSON_THROW_ON_ERROR);
            };
            $token = $tokens['ROLE_POWER_AUTOMATE'];
            $request(null, $payload, 401);
            $request($tokens['ROLE_MANAGER'], $payload, 403);
            $request($token, '{', 400, raw: true);
            $request($token, $payload, 415, 'text/plain');
            $preview = $request($tokens['ROLE_ADMIN'], $payload + ['dryRun' => true], 200);
            self::assertSame('preview', $preview['status']);
            self::assertSame(885, $preview['payout']);
            self::assertSame(4, $preview['nights']);
            $count = fn ($table) => (int) $db->fetchOne("SELECT COUNT(*) FROM $table WHERE confirmation_code = ?", [$code]);
            self::assertSame(0, $count('airbnb_email_import'));
            self::assertSame(0, $count('all_bookings'));
            $request($token, ['payout' => 989] + $payload, 422);
            $request($token, $payload + ['recoverLegacy' => true], 409);
            foreach ([true, false] as $previewMode) {
                $request($token, ['dryRun' => $previewMode, 'weekly_discount' => -1050, 'payout' => 40] + $payload, 422);
                $request($token, ['dryRun' => $previewMode, 'monthly_discount' => -900.01, 'payout' => 89.99] + $payload, 422);
                self::assertSame(0, $count('all_bookings'));
                self::assertSame(0, $count('airbnb_email_import'));
            }
            $db->beginTransaction();
            try {
                $zero = ['weekly_discount' => -1000, 'payout' => 90] + $payload;
                self::assertSame(0, $request($token, ['dryRun' => true] + $zero, 200)['room_fee']);
                $freeRoom = $request($token, $zero, 201);
                self::assertSame(0, $freeRoom['room_fee']);
                self::assertSame(0.0, (float) $db->fetchOne('SELECT room_fee FROM all_bookings WHERE id = ?', [$freeRoom['booking_id']]));
                self::assertSame('duplicate', $request($token, $zero, 200)['status']);
            } finally {
                $db->rollBack();
                $em->clear();
            }
            $created = $request($token, $payload, 201);
            self::assertSame('created', $created['status']);
            self::assertSame('duplicate', $request($token, $payload, 200)['status']);
            $request($token, ['guest_name' => 'Different'] + $payload, 409);
            self::assertSame(1, $count('airbnb_email_import'));
            $audit = $db->fetchAssociative('SELECT * FROM airbnb_email_import WHERE confirmation_code = ?', [$code]);
            foreach ([
                'listing_id' => $listing, 'adults' => 1, 'children' => 1, 'currency' => 'MXN',
                'room_fee_total' => '1000.00', 'host_taxes' => '160.00', 'nightly_rate_adjustment' => '0.00',
                'monthly_discount' => '0.00', 'weekly_discount' => '-100.00', 'host_service_fee' => '-170.00',
                'airbnb_payout' => '990.00', 'withholding_base' => '1000.00', 'income_tax_withheld' => '25.00',
                'vat_withheld' => '80.00', 'import_method' => 'structured_api',
            ] as $field => $value) {
                self::assertSame($value, $audit[$field], $field);
            }
            self::assertNotEmpty($audit['imported_at']);
            $entity = $em->find(\App\Entity\AirbnbEmailImport::class, $audit['id']);
            self::assertSame($listing, $entity->getListingId());
            self::assertSame('990.00', $entity->getAirbnbPayout());
            self::assertSame($audit['imported_at'], $entity->getImportedAt()->format('Y-m-d H:i:s'));
            self::assertSame(885.0, (float) $audit['payout']);
            self::assertSame(225.0, (float) $audit['room_fee']);
            self::assertSame(1, $count('all_bookings'));
            $slices = $db->fetchAllKeyValue(
                'SELECT `year_month`, nights_in_month FROM booking_month_slice WHERE booking_id = ? ORDER BY `year_month`',
                [$created['booking_id']]
            );
            self::assertSame(['2030-12' => 2, '2031-01' => 2], array_map('intval', $slices));
            $row = $db->fetchAssociative('SELECT * FROM all_bookings WHERE id = ?', [$created['booking_id']]);
            self::assertSame($unit->getId(), (int) $row['unit_id']);
            self::assertSame(885.0, (float) $row['payout']);
            self::assertSame(225.0, (float) $row['room_fee']);
            self::assertSame(4, (int) $row['days']);
            $db->update('unit', ['status' => 'Inactive'], ['id' => $unit->getId()]);
            $request($token, $payload, 422);
            $db->update('unit', ['status' => 'Active'], ['id' => $unit->getId()]);
            $request($token, ['listing_id' => '99999999999999999999999'] + $payload, 422);

            $unit = $em->find(\App\Entity\Unit::class, $unit->getId());
            $em->refresh($unit);
            $icalCode = 'HM'.strtoupper(bin2hex(random_bytes(4)));
            $in = new \DateTime('2031-02-01');
            $out = new \DateTime('2031-02-05');
            $event = (new \App\Entity\IcalEvent())->setUnit($unit)->setEventType('reservation')
                ->setUid($icalCode)->setReservationCode($icalCode)->setDtstart($in)->setDtend($out)
                ->setLastSeenAt(new \DateTime())->setCreatedAt(new \DateTime())->setUpdatedAt(new \DateTime());
            $em->persist($event);
            $em->flush();
            $container->get(\App\Service\ICal\BookingIcalReconcileService::class)->reconcile($unit->getId(), $in, $out);
            $id = $db->fetchOne('SELECT id FROM all_bookings WHERE confirmation_code = ?', [$icalCode]);
            self::assertNotFalse($id);
            $ical = ['confirmation_code' => $icalCode, 'check_in' => '2031-02-01', 'check_out' => '2031-02-05'] + $payload;
            $request($token, ['check_out' => '2031-02-06'] + $ical, 409);
            self::assertSame('updated_ical', $request($token, $ical + ['dry_run' => true], 200)['action']);
            self::assertSame('Missing email', $db->fetchOne('SELECT guest_name FROM all_bookings WHERE id = ?', [$id]));
            $snapshot = static function () use ($db, $unit, $icalCode, $code, $id): array {
                $rows = [];
                foreach (['all_bookings', 'ical_events', 'hk_cleanings', 'booking_month_slice'] as $table) {
                    $rows[$table] = $db->fetchAllAssociative("SELECT * FROM $table WHERE unit_id = ?", [$unit->getId()]);
                }
                $rows['placeholder'] = $db->fetchAssociative('SELECT * FROM all_bookings WHERE id = ?', [$id]);
                $rows['stage'] = $db->fetchAllAssociative('SELECT * FROM airbnb_email_import WHERE confirmation_code IN (?, ?) ORDER BY id', [$icalCode, $code]);
                return $rows;
            };
            // The fallback must short-circuit even if the legacy parser cannot read this template.
            $legacy = static function (string $confirmation, bool $parseable = false, string $checkout = '5 Feb', ?string $name = null) use ($tokens, $code) {
                $body = $parseable
                    ? str_replace('TEST16NOADJ', $confirmation, file_get_contents(__DIR__.'/../Fixtures/Airbnb/confirmation_16_percent_no_adjustment.txt'))
                    : 'Confirmation code '.$confirmation;
                if ($parseable) {
                    $body .= "\n".($name ?? 'Listing '.$code)."\nEntire home/flat\nGUESTS\n\n2\nCheck-in\n\n1 Feb\nCheckout\n\n".$checkout;
                }
                return self::$kernel->handle(Request::create('/api/airbnb-import', 'POST', [], [], [], [
                    'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
                    'HTTP_AUTHORIZATION' => 'Bearer '.$tokens['ROLE_ADMIN'],
                ], json_encode(['receivedDate' => '2031-01-01', 'guestName' => 'Different Guest', 'body' => $body])));
            };
            $assertSkipped = static function (string $confirmation) use ($legacy, $snapshot): void {
                $before = $snapshot();
                $response = $legacy(strtolower($confirmation));
                self::assertSame(200, $response->getStatusCode(), $response->getContent());
                self::assertSame(['success' => true, 'status' => 'duplicate', 'code' => $confirmation],
                    json_decode($response->getContent(), true));
                self::assertSame($before, $snapshot());
                $retry = $legacy($confirmation, true);
                self::assertSame($response->getContent(), $retry->getContent());
                self::assertSame($before, $snapshot());
            };
            $assertSkipped($code);
            $before = $snapshot();
            self::assertSame(409, $legacy($icalCode, true, '6 Feb')->getStatusCode());
            self::assertSame(409, $legacy($icalCode, true, '5 Feb', 'Unknown '.$code)->getStatusCode());
            self::assertSame($before, $snapshot());
            $cases = [
                'changed provenance' => ['last_updated_via' => 'ical-reconcile'],
                'paid' => ['is_paid' => 1],
                'nonzero' => ['payout' => 1],
                'sub-cent payout' => ['payout' => 0.000001],
                'conflict' => ['date_sync_status' => 'conflict'],
                'suspected' => ['date_sync_status' => 'suspected_cancelled'],
                'cancelled sync' => ['date_sync_status' => 'cancelled'],
                'past' => ['status' => 'Past'],
                'cancelled' => ['status' => 'Cancelled'],
                'block' => [],
                'cancelled event' => [],
                'wrong dates' => [],
                'wrong type' => [],
                'wrong event code' => [],
                'wrong booking code' => ['reservation_code' => 'OTHER'],
                'wrong confirmation' => ['confirmation_code' => 'OTHER'],
                'wrong stay' => ['check_in' => '2031-02-02'],
                'wrong unit' => ['unit_id' => null],
                'ambiguous booking' => [],
                'multiple events' => [],
                'shared event' => [],
            ];
            $failures = [];
            foreach ([true, false] as $linked) {
                foreach ($cases as $case => $changes) {
                    $db->beginTransaction();
                    try {
                        $db->update('all_bookings', $changes + ['ical_event_id' => $linked ? $event->getId() : null], ['id' => $id]);
                        if ($case === 'multiple events') {
                            $extra = $db->fetchAssociative('SELECT * FROM ical_events WHERE id = ?', [$event->getId()]);
                            unset($extra['id']);
                            $extra['uid'] .= '-duplicate';
                            $db->insert('ical_events', $extra);
                        } elseif ($case === 'ambiguous booking') {
                            $db->update('all_bookings', ['reservation_code' => $icalCode], ['id' => $created['booking_id']]);
                        } elseif ($case === 'shared event') {
                            $db->update('all_bookings', ['ical_event_id' => $event->getId()], ['id' => $created['booking_id']]);
                        } elseif ($case === 'block') {
                            $db->update('ical_events', ['is_block' => 1], ['id' => $event->getId()]);
                        } elseif ($case === 'cancelled event') {
                            $db->update('ical_events', ['status' => 'CANCELLED'], ['id' => $event->getId()]);
                        } elseif ($case === 'wrong event code') {
                            $db->update('ical_events', ['reservation_code' => 'OTHER'], ['id' => $event->getId()]);
                        } elseif ($case === 'wrong type') {
                            $db->update('ical_events', ['event_type' => 'block'], ['id' => $event->getId()]);
                        } elseif ($case === 'wrong dates') {
                            $db->update('ical_events', ['dtend' => '2031-02-06'], ['id' => $event->getId()]);
                        }
                        $before = $snapshot();
                        foreach ([true, false] as $dryRun) {
                            $em->clear();
                            $response = $send($token, $ical + ['dryRun' => $dryRun]);
                            $body = json_decode($response->getContent(), true, flags: JSON_THROW_ON_ERROR);
                            $label = ($linked ? 'linked' : 'replacement').' '.$case.($dryRun ? ' preview' : ' write');
                            if ($response->getStatusCode() !== 409 || ($body['persisted'] ?? null) !== false || $before !== $snapshot()) {
                                $failures[$label] = $response->getStatusCode();
                            }
                        }
                        $em->clear();
                        $fallback = $legacy($icalCode, true);
                        self::assertSame(409, $fallback->getStatusCode(), $label.' fallback');
                        self::assertSame($before, $snapshot(), $label.' fallback changed records');
                    } finally {
                        $db->rollBack();
                        $em->clear();
                    }
                }
            }
            self::assertSame([], $failures);

            // Reprocessing a staged conflict must not bypass the HTTP check.
            $db->beginTransaction();
            try {
                $db->update('all_bookings', ['date_sync_status' => 'conflict'], ['id' => $id]);
                $em->clear();
                $pending = (new \App\Entity\AirbnbEmailImport())->setConfirmationCode($icalCode)
                    ->setSource('Airbnb')->setBookingDate(new \DateTime('2031-01-01'))->setGuestName('Blocked')
                    ->setListingName('Listing '.$code)->setCheckIn('1 Feb')->setCheckOut('5 Feb')
                    ->setGuests(2)->setCleaningFee(100)->setRoomFee(225)->setPayout(885);
                $em->persist($pending);
                $em->flush();
                self::assertSame('Missing email', $db->fetchOne('SELECT guest_name FROM all_bookings WHERE id = ?', [$id]));
                $before = $snapshot();
                $container->get(\App\Service\BookingProcessingService::class)->processLegacyEmail($pending);
                self::assertSame($before, $snapshot());
                $freshCode = 'HM'.strtoupper(bin2hex(random_bytes(4)));
                self::assertSame(200, $legacy($freshCode, true)->getStatusCode());
                self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM all_bookings WHERE confirmation_code = ?', [$freshCode]));
                self::assertSame('Missing email', $db->fetchOne('SELECT guest_name FROM all_bookings WHERE id = ?', [$id]));
                $assertSkipped($freshCode);
            } finally {
                $db->rollBack();
                $em->clear();
            }

            // Successful legacy fallback and retries use the same event and booking.
            $db->beginTransaction();
            try {
                $fallback = $legacy($icalCode, true);
                self::assertSame(200, $fallback->getStatusCode(), substr($fallback->getContent(), 0, 180));
                self::assertSame('Different Guest', $db->fetchOne('SELECT guest_name FROM all_bookings WHERE id = ?', [$id]));
                self::assertSame($event->getId(), (int) $db->fetchOne('SELECT ical_event_id FROM all_bookings WHERE id = ?', [$id]));
                self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM booking_month_slice WHERE booking_id = ?', [$id]));
                self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM hk_cleanings WHERE booking_id = ?', [$id]));
                $assertSkipped($icalCode);
            } finally {
                $db->rollBack();
                $em->clear();
            }

            // A linked placeholder can still be enriched exactly once.
            $db->beginTransaction();
            try {
                $linkedResult = $request($token, $ical, 200);
                self::assertSame('updated_ical', $linkedResult['status']);
                self::assertSame((int) $id, $linkedResult['booking_id']);
                self::assertNull($linkedResult['replacement_event_id']);
                $assertSkipped($icalCode);
                $savedRows = $snapshot();
                self::assertSame('duplicate', $request($token, $ical, 200)['status']);
                self::assertSame($savedRows, $snapshot());
            } finally {
                $db->rollBack();
                $em->clear();
            }
            // Simulate the gap between calendar replacement and reconciliation.
            $db->update('all_bookings', ['ical_event_id' => null, 'date_sync_status' => 'suspected_cancelled'], ['id' => $id]);
            $em->clear();
            self::assertSame(409, $legacy($icalCode)->getStatusCode());
            $request($token, $ical, 409);
            $db->update('all_bookings', ['date_sync_status' => 'matched'], ['id' => $id]);
            foreach (['is_block' => 1, 'status' => 'CANCELLED', 'dtend' => '2031-02-06', 'reservation_code' => 'OTHER'] as $field => $bad) {
                $original = $db->fetchOne("SELECT $field FROM ical_events WHERE id = ?", [$event->getId()]);
                $db->update('ical_events', [$field => $bad], ['id' => $event->getId()]);
                $em->clear();
                $request($token, $ical, 409);
                $db->update('ical_events', [$field => $original], ['id' => $event->getId()]);
            }
            $copy = $db->fetchAssociative('SELECT * FROM ical_events WHERE id = ?', [$event->getId()]);
            unset($copy['id']);
            $copy['uid'] .= '-second';
            $db->insert('ical_events', $copy);
            $secondEvent = $db->lastInsertId();
            $em->clear();
            $request($token, $ical, 409);
            $db->update('ical_events', ['reservation_code' => 'OTHER'], ['id' => $secondEvent]);
            $em->clear();
            $preview = $request($token, $ical + ['dryRun' => true], 200);
            self::assertSame('updated_ical', $preview['action']);
            self::assertSame($event->getId(), $preview['replacement_event_id']);
            self::assertNull($db->fetchOne('SELECT ical_event_id FROM all_bookings WHERE id = ?', [$id]));
            $updated = $request($token, $ical, 200);
            self::assertSame('updated_ical', $updated['status']);
            self::assertSame((int) $id, $updated['booking_id']);
            self::assertSame($event->getId(), (int) $db->fetchOne('SELECT ical_event_id FROM all_bookings WHERE id = ?', [$id]));
            self::assertSame('duplicate', $request($token, $ical, 200)['status']);
            // A pre-existing email must still block a second enrichment.
            $db->update('all_bookings', ['ical_event_id' => null, 'guest_name' => 'Missing email',
                'is_paid' => 0, 'guest_type' => null, 'date_sync_status' => 'matched',
                'payout' => 0, 'last_updated_via' => 'ical-create'], ['id' => $id]);
            $em->clear();
            $conflict = $request($token, $ical + ['dryRun' => true], 409);
            self::assertSame($event->getId(), $conflict['replacement_event_id']);
            $request($token, $ical, 409);
            self::assertNull($db->fetchOne('SELECT ical_event_id FROM all_bookings WHERE id = ?', [$id]));
            $recover = $ical + ['recoverLegacy' => true];
            $request($token, $recover, 409); // A valid structured staging record is never recoverable.
            $db->update('airbnb_email_import', ['unit_id' => null, 'check_in' => '5 stars', 'check_out' => '5 Feb',
                'room_fee' => 250], ['confirmation_code' => $icalCode]);
            $em->clear();
            $request($token, $ical, 409);
            $request($token, $recover, 409); // Structured rows cannot be legacy recovery candidates.
            $legacyFields = array_fill_keys([
                'listing_id', 'adults', 'children', 'currency', 'room_fee_total', 'host_taxes',
                'nightly_rate_adjustment', 'monthly_discount', 'weekly_discount', 'host_service_fee',
                'airbnb_payout', 'withholding_base', 'income_tax_withheld', 'vat_withheld', 'import_method', 'imported_at',
            ], null);
            $db->update('airbnb_email_import', $legacyFields, ['confirmation_code' => $icalCode]);
            $request($token, ['guest_name' => 'Other'] + $recover, 409);
            $request($token, ['host_service_fee' => -169, 'payout' => 991] + $recover, 409);
            $stage = fn () => $db->fetchAssociative('SELECT * FROM airbnb_email_import WHERE confirmation_code = ?', [$icalCode]);
            $db->update('all_bookings', ['is_paid' => 1], ['id' => $id]);
            $em->clear();
            $protected = $snapshot();
            $request($token, $recover + ['dryRun' => true], 409);
            $request($token, $recover, 409);
            self::assertSame($protected, $snapshot());
            $db->update('all_bookings', ['is_paid' => 0], ['id' => $id]);
            $em->clear();
            $before = $stage();
            foreach (['check_out' => '6 Feb', 'check_in' => '1 Feb', 'room_fee' => 199, 'unit_id' => '1'] as $field => $bad) {
                $db->update('airbnb_email_import', [$field => $bad], ['confirmation_code' => $icalCode]);
                $request($token, $recover, 409);
                $db->update('airbnb_email_import', [$field => $before[$field]], ['confirmation_code' => $icalCode]);
            }
            $db->update('all_bookings', ['ical_event_id' => $event->getId()], ['id' => $id]);
            $em->clear();
            self::assertSame('recovered_legacy', $request($token, $recover + ['dryRun' => true], 200)['action']);
            $db->update('all_bookings', ['ical_event_id' => null], ['id' => $id]);
            $em->clear();
            $preview = $request($token, $recover + ['dryRun' => true], 200);
            self::assertSame('recovered_legacy', $preview['action']);
            self::assertFalse($preview['persisted']);
            self::assertNull($db->fetchOne('SELECT ical_event_id FROM all_bookings WHERE id = ?', [$id]));
            $saved = $request($token, $recover, 200);
            self::assertSame('recovered_legacy', $saved['status']);
            self::assertSame((int) $id, $saved['booking_id']);
            self::assertSame($event->getId(), (int) $db->fetchOne('SELECT ical_event_id FROM all_bookings WHERE id = ?', [$id]));
            self::assertSame($before, $stage());
            self::assertSame('duplicate', $request($token, $recover, 200)['status']);
            $request($token, ['guest_name' => 'Other'] + $recover, 409);
            self::assertSame('Synthetic Guest', $db->fetchOne('SELECT guest_name FROM all_bookings WHERE id = ?', [$id]));
            $other = (new \App\Entity\Unit())->setUnitName('Other_'.$code)->setStatus('Active')
                ->setAirbnbId($listing)->setCity('Tulum')->setPaymentType('OWNERS2');
            $em->persist($other);
            $em->flush();
            $request($token, $payload, 409);
            $db->update('unit', ['airbnb_id' => null], ['id' => $other->getId()]);
            $db->update('all_bookings', ['status' => 'Cancelled'], ['id' => $id]);
            $request($token, $ical, 409);
            self::assertSame('Cancelled', $db->fetchOne('SELECT status FROM all_bookings WHERE id = ?', [$id]));

            // A full form save must preserve the import until a rate input actually changes.
            $bookingId = $created['booking_id'];
            $manual = static function (string $path, string $method, array $fields, int $status = 200) use ($em, $tokens): void {
                $em->clear();
                $response = self::$kernel->handle(Request::create('/api/bookings/'.$path, $method, [], [], [], [
                    'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
                    'HTTP_AUTHORIZATION' => 'Bearer '.$tokens['ROLE_ADMIN'],
                ], json_encode($fields)));
                self::assertSame($status, $response->getStatusCode());
            };
            foreach ([
                [['notes' => 'Synthetic edit', 'checkIn' => '2030-12-30', 'checkOut' => '2031-01-03',
                    'payout' => 885, 'cleaningFee' => 100], 225.0],
                [['checkOut' => '2031-01-04'], 186.90],
                [['payout' => 940], 200.0],
                [['cleaningFee' => 520], 100.0],
            ] as [$fields, $expected]) {
                $manual((string) $bookingId, 'PUT', $fields);
                self::assertSame($expected, (float) $db->fetchOne('SELECT room_fee FROM all_bookings WHERE id=?', [$bookingId]));
                self::assertSame([$expected, $expected], array_map('floatval', $db->fetchFirstColumn(
                    'SELECT room_fee_in_month FROM booking_month_slice WHERE booking_id=?', [$bookingId]
                )));
            }
            self::assertSame(225.0, (float) $db->fetchOne('SELECT room_fee FROM airbnb_email_import WHERE confirmation_code=?', [$code]));
            $manual('manual-airbnb', 'POST', [
                'unitId' => $unit->getId(), 'guestName' => 'Manual', 'confirmationCode' => 'M'.$code,
                'paymentMethod' => 'cash', 'commissionPercent' => 99,
                'notes' => ' <b>Quiet</b> &amp; cool ', 'checkInNotes' => '  Gate A ', 'checkOutNotes' => 'Leave keys',
                'check_in' => '2032-01-01', 'check_out' => '2032-01-02', 'guests' => 1,
                'payout' => 940, 'cleaning_fee' => 100,
            ]);
            self::assertSame('platform', $db->fetchOne('SELECT payment_method FROM all_bookings WHERE confirmation_code=?', ['M'.$code]));
            self::assertSame(1000.0, (float) $db->fetchOne('SELECT room_fee FROM all_bookings WHERE confirmation_code=?', ['M'.$code]));
            $manual('manual-airbnb', 'POST', [
                'unitId' => $unit->getId(), 'guestName' => 'Duplicate', 'confirmationCode' => 'M'.$code,
                'checkIn' => '2032-02-01', 'checkOut' => '2032-02-02', 'guests' => 1,
                'payout' => 940, 'cleaningFee' => 100,
            ], 409);
            self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM all_bookings WHERE confirmation_code=?', ['M'.$code]));

            $manualRow = static fn (string $prefix) => $db->fetchAssociative(
                'SELECT * FROM all_bookings WHERE confirmation_code=?', [$prefix.$code]
            );
            $first = $manualRow('M');
            self::assertSame('Quiet & cool', $first['notes']);
            self::assertSame('Gate A', $first['check_in_notes']);
            self::assertSame('Leave keys', $first['check_out_notes']);
            $configured = static function (int $unitId, string $date) use ($tokens): float {
                $response = self::$kernel->handle(Request::create('/api/bookings/manual-airbnb/commission', 'GET',
                    ['unitId' => $unitId, 'checkIn' => $date], [], [], [
                        'HTTP_ACCEPT' => 'application/json', 'HTTP_AUTHORIZATION' => 'Bearer '.$tokens['ROLE_ADMIN'],
                    ]));
                self::assertSame(200, $response->getStatusCode());
                return (float) json_decode($response->getContent(), true)['commissionPercent'];
            };
            $rate = $configured($unit->getId(), '2032-01-01');
            self::assertSame((float) $db->fetchOne("SELECT default_commission_percentage FROM booking_config WHERE config_code='o2_0825'"), $rate);
            self::assertSame($rate, (float) $first['commission_percent']);
            self::assertSame(1, (int) $db->fetchOne('SELECT COUNT(*) FROM hk_cleanings WHERE booking_id=?', [$first['id']]));
            self::assertSame(1000.0, (float) $db->fetchOne('SELECT room_fee_in_month FROM booking_month_slice WHERE booking_id=?', [$first['id']]));
            $manual((string) $first['id'], 'PUT', ['commission_percent' => 99]);
            self::assertSame($rate, (float) $manualRow('M')['commission_percent']);

            $base = ['unitId' => $unit->getId(), 'guestName' => 'Manual', 'guests' => 1, 'payout' => 940, 'cleaningFee' => 100];
            $manual('manual-airbnb', 'POST', $base + [
                'confirmationCode' => 'E'.$code, 'checkIn' => '2032-02-01', 'checkOut' => '2032-02-16',
                'notes' => ' ', 'checkInNotes' => '', 'checkOutNotes' => null,
            ]);
            $empty = $manualRow('E');
            self::assertSame(['', '', ''], [$empty['notes'], $empty['check_in_notes'], $empty['check_out_notes']]);
            $db->update('unit', ['payment_type' => 'CLIENT'], ['id' => $unit->getId()]);
            $em->clear();
            $clientRate = $configured($unit->getId(), '2032-03-01');
            $configs = self::getContainer()->get(\App\Service\ReservationConfigService::class);
            self::assertSame($configs->forClientAirbnb(new \DateTimeImmutable('2032-03-01'))->getDefaultCommissionPercentage(), $clientRate);
            $manual('manual-airbnb', 'POST', $base + [
                'confirmationCode' => 'L'.$code, 'checkIn' => '2032-03-01', 'checkOut' => '2032-03-17',
                'checkInNotes' => '&lt;b&gt;Gate B&lt;/b&gt;', 'checkOutNotes' => "Keys here\nCheck meter",
                'commission_percent' => 99,
            ]);
            $long = $manualRow('L');
            self::assertSame("Gate B\nCheck meter", $long['check_in_notes']);
            self::assertSame("Keys here\nCheck meter", $long['check_out_notes']);
            self::assertSame($clientRate, (float) $long['commission_percent']);
        } finally {
            $db->rollBack();
            if (isset($code)) {
                self::assertFalse($db->fetchOne('SELECT id FROM all_bookings WHERE confirmation_code = ?', [$code]));
                self::assertFalse($db->fetchOne('SELECT id FROM airbnb_email_import WHERE confirmation_code = ?', [$code]));
            }
            self::ensureKernelShutdown();
        }
    }
}

// Preserve the development safety configuration while enabling Symfony's test container.
class ReservationTestKernel extends Kernel
{
    public function getProjectDir(): string { return dirname(__DIR__, 2); }
    public function getCacheDir(): string { return $this->getProjectDir().'/var/cache/reservation_import_test'; }
    protected function configureContainer(ContainerConfigurator $container): void
    {
        parent::configureContainer($container);
        $container->extension('framework', ['test' => true]);
    }
}

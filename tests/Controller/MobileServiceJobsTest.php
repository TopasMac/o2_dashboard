<?php

namespace App\Tests\Controller;

use App\Controller\Api\MobileServiceJobsController;
use App\Entity\{Employee, ServiceJob, ServiceProvider, TransactionCategory, Unit, User};
use App\Service\MobileServiceJobAccess;
use App\Doctrine\ServiceJobUtcDateTimeType;
use Doctrine\DBAL\LockMode;
use Doctrine\DBAL\Platforms\MySQL80Platform;
use Doctrine\ORM\{EntityManagerInterface, Query, QueryBuilder};
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\Container;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Exception\{AccessDeniedHttpException, BadRequestHttpException, ConflictHttpException};
use Symfony\Component\Security\Core\Authentication\Token\Storage\TokenStorage;
use Symfony\Component\Security\Core\Authentication\Token\UsernamePasswordToken;

final class MobileServiceJobsTest extends TestCase
{
    private function actor(int $id = 4, string $area = 'Cleaner'): User
    {
        $employee = (new Employee())->setName('Synthetic employee')->setShortName('Test worker')->setArea($area)->setCity('Tulum')->setPlatformEnabled(true);
        (new \ReflectionProperty(Employee::class, 'id'))->setValue($employee, $id);
        $user = (new User())->setName('Test account')->setRoles(['ROLE_EMPLOYEE'])->setEmployee($employee);
        (new \ReflectionProperty(User::class, 'id'))->setValue($user, $id);
        return $user;
    }

    private function job(User $user): ServiceJob
    {
        $provider = (new ServiceProvider())->setEmployee($user->getEmployee());
        $unit = (new Unit())->setUnitName('Synthetic unit')->setCity('Playa del Carmen')->setAccessCode('synthetic-code');
        (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, 1);
        return new ServiceJob($unit, (new TransactionCategory())->setName('Mantenimiento'), new \DateTimeImmutable('2026-12-04'), 'Synthetic job', $provider, 'Admin instructions');
    }

    private function controller(User $user, EntityManagerInterface $em): MobileServiceJobsController
    {
        $container = new Container();
        $tokens = new TokenStorage();
        $tokens->setToken(new UsernamePasswordToken($user, 'main', $user->getRoles()));
        $container->set('security.token_storage', $tokens);
        $controller = new MobileServiceJobsController($em, new MobileServiceJobAccess());
        $controller->setContainer($container);
        return $controller;
    }

    private function update(User $user, ServiceJob $job, array $data): array
    {
        $em = $this->createMock(EntityManagerInterface::class);
        $em->expects(self::once())->method('find')->with(ServiceJob::class, 12, LockMode::PESSIMISTIC_WRITE)->willReturn($job);
        $em->method('wrapInTransaction')->willReturnCallback(static fn ($callback) => $callback());
        $response = $this->controller($user, $em)->update(12, Request::create('/', 'PATCH', content: json_encode($data)));
        return json_decode($response->getContent(), true, flags: JSON_THROW_ON_ERROR)['job'];
    }

    public function testOwnCompletionNotesAttributionAndRetryAreAtomicAndIndependentOfFinances(): void
    {
        $user = $this->actor(); $job = $this->job($user);
        $result = $this->update($user, $job, ['complete' => true, 'workerNotes' => 'Delivered']);
        self::assertSame('done', $result['status']);
        self::assertSame('Delivered', $result['workerNotes']);
        self::assertSame('Admin instructions', $result['instructions']);
        self::assertSame(4, $result['doneBy']['id']);
        self::assertSame('Test worker', $result['doneBy']['name']);
        self::assertFalse($result['doneBy']['isAdmin']);
        self::assertStringEndsWith('Z', $result['doneAt']);
        self::assertSame(0, $job->getAllocations()->count());
        self::assertArrayNotHasKey('allocations', $result);
        self::assertArrayNotHasKey('bill_to', $result);
        $again = $this->update($user, $job, ['complete' => true, 'workerNotes' => 'Delivered']);
        self::assertSame($result['doneAt'], $again['doneAt']);
        self::assertSame($result['doneBy'], $again['doneBy']);
    }

    public function testCleaningExclusionDoesNotBlockAnExplicitlyAssignedServiceJob(): void
    {
        $user = $this->actor(); $job = $this->job($user);
        (new \ReflectionProperty(Unit::class, 'id'))->setValue($job->getUnit(), 51);
        $user->getEmployee()->excludeCleaningUnit($job->getUnit());
        $result = $this->update($user, $job, ['complete' => true]);
        self::assertSame(51, $result['unitId']);
        self::assertSame('done', $result['status']);
        self::assertSame('synthetic-code', $result['access']['accessCode']);
    }

    public function testSavingDraftDoesNotCompleteOrOverwriteInstructions(): void
    {
        $u = $this->actor(); $job = $this->job($u);
        $result = $this->update($u, $job, ['workerNotes' => 'In progress', 'complete' => false]);
        self::assertSame('pending', $result['status']);
        self::assertNull($result['doneAt']);
        self::assertSame('Admin instructions', $job->getNotes());
    }

    public function testAnotherEmployeesJobIsDeniedEvenInSameCity(): void
    {
        $job = $this->job($this->actor(8));
        $this->expectException(AccessDeniedHttpException::class);
        $this->update($this->actor(), $job, ['complete' => true]);
    }

    public function testUnassignedJobsAreDenied(): void
    {
        $u = $this->actor(); $job = $this->job($u);
        $job->schedule($job->getUnit(), $job->getCategory(), $job->getScheduledDate(), $job->getDescription(), null, $job->getNotes());
        $this->expectException(AccessDeniedHttpException::class);
        $this->update($u, $job, ['complete' => true]);
    }

    public function testInactiveProviderIsDenied(): void
    {
        $u = $this->actor(); $job = $this->job($u); $job->getProvider()->setIsActive(false);
        $this->expectException(AccessDeniedHttpException::class);
        $this->update($u, $job, ['complete' => true]);
    }

    public function testCancelledJobsCannotBeCompleted(): void
    {
        $u = $this->actor(); $job = $this->job($u); $job->setStatus('cancelled');
        $this->expectException(ConflictHttpException::class);
        $this->update($u, $job, ['complete' => true]);
    }

    public function testOwnCompletedNotesPreserveAttribution(): void
    {
        $u = $this->actor(); $job = $this->job($u); $job->complete($u);
        $time = $job->getDoneAt();
        $row = $this->update($u, $job, ['workerNotes' => ' Revised ']);
        self::assertTrue($row['canEditNotes']);
        self::assertSame('Revised', $job->getWorkerNotes());
        self::assertSame($time, $job->getDoneAt());
        self::assertSame($u, $job->getDoneBy());
    }

    public function testBothAllocationTypesLockNotes(): void
    {
        foreach (['getAllocations', 'getShuttleAllocations'] as $getter) {
            $u = $this->actor(); $job = $this->job($u); $job->complete($u);
            $job->$getter()->add(new \stdClass());
            self::assertTrue(MobileServiceJobsController::row($job, $u)['closed']);
            try {
                $this->update($u, $job, ['workerNotes' => 'Overwrite']);
                self::fail('Expected locked job');
            } catch (ConflictHttpException) {
                self::assertNull($job->getWorkerNotes());
            }
        }
    }

    public function testOtherWorkersCompletedNotesAreReadOnly(): void
    {
        $u = $this->actor(); $job = $this->job($u); $job->complete($this->actor(9));
        $this->expectException(ConflictHttpException::class);
        $this->update($u, $job, ['workerNotes' => 'Overwrite']);
    }

    public function testWorkersCannotReopen(): void
    {
        $u = $this->actor(); $job = $this->job($u); $job->complete($u);
        $this->expectException(AccessDeniedHttpException::class);
        $this->controller($u, $this->createMock(EntityManagerInterface::class))->update(12, Request::create('/', 'PATCH', content: '{"reopen":true}'));
    }

    public function testAdminCanReopenAndRecompleteWithNewAttribution(): void
    {
        $u = $this->actor(); $job = $this->job($u); $job->complete($u, new \DateTimeImmutable('2026-01-01T00:00:00Z'));
        $admin = $this->actor(99); $admin->setRoles(['ROLE_ADMIN']);
        $opened = $this->update($admin, $job, ['reopen' => true]);
        self::assertSame('pending', $opened['status']); self::assertNull($opened['doneAt']); self::assertNull($opened['doneBy']);
        $result = $this->update($admin, $job, ['complete' => true]);
        self::assertSame('Admin · Test worker', $result['doneBy']['name']);
        self::assertTrue($result['doneBy']['isAdmin']);
        self::assertSame(99, $result['doneBy']['id']);
    }

    public function testCancellingCompletedWorkClearsAttributionButPreservesWorkerNotes(): void
    {
        $user = $this->actor(); $job = $this->job($user);
        $job->setWorkerNotes('Keep completed work notes');
        $job->complete($user, new \DateTimeImmutable('2026-12-03T19:20:00Z'));
        $job->setStatus(ServiceJob::CANCELLED);
        $completion = MobileServiceJobsController::completion($job);
        self::assertNull($completion['doneAt']);
        self::assertNull($completion['doneBy']);
        self::assertSame('Keep completed work notes', $completion['workerNotes']);
    }

    public function testHistoricalDoneRowsDoNotAcquireInventedAttribution(): void
    {
        $u = $this->actor(); $job = $this->job($u); $job->setStatus('done');
        $result = $this->update($u, $job, ['complete' => true]);
        self::assertNull($result['doneAt']); self::assertNull($result['doneBy']);
    }

    public function testWorkerListUsesAssignmentWithoutCleaningCityAndExcludesCancelled(): void
    {
        $u = $this->actor(); $job = $this->job($u);
        $em = $this->createMock(EntityManagerInterface::class);
        $query = $this->getMockBuilder(Query::class)->disableOriginalConstructor()->onlyMethods(['getResult'])->getMock();
        $query->method('getResult')->willReturn([$job]);
        $qb = new QueryBuilder($em); $em->method('createQueryBuilder')->willReturn($qb);
        $em->expects(self::once())->method('createQuery')->with(self::callback(static fn ($dql) => str_contains($dql, 'provider.employee = :employee') && str_contains($dql, 'job.status <> :cancelled') && !str_contains($dql, 'unit.city = :city')))->willReturn($query);
        $response = $this->controller($u, $em)->list(Request::create('/?date=2026-12-04&city=Playa%20del%20Carmen&employeeId=8'));
        self::assertTrue($response->headers->hasCacheControlDirective('private'));
        self::assertTrue($response->headers->hasCacheControlDirective('no-store'));
        self::assertSame($u->getEmployee(), $qb->getParameter('employee')->getValue());
        $result = json_decode($response->getContent(), true)['jobs'][0];
        self::assertSame('synthetic-code', $result['access']['accessCode']);
        self::assertArrayNotHasKey('provider', $result);
    }

    public function testUnprivilegedOrDisabledActorsAreDenied(): void
    {
        $access = new MobileServiceJobAccess();
        $actors = [
            $this->actor(1, 'Handyman'),
            $this->actor()->setRoles(['ROLE_CLIENT']),
            $this->actor()->setRoles(['ROLE_MANAGER', 'ROLE_EMPLOYEE']),
            $this->actor()->setEmployee(null),
            $this->actor()->setIsEnabled(false),
        ];
        $disabled = $this->actor(); $disabled->getEmployee()->setPlatformEnabled(false); $actors[] = $disabled;
        $inactive = $this->actor(); $inactive->getEmployee()->setStatus('Inactive'); $actors[] = $inactive;
        foreach ($actors as $actor) {
            try {$access->assertActor($actor); self::fail('Actor should be denied');}
            catch (AccessDeniedHttpException) { self::assertTrue(true); }
        }
    }

    public function testInvalidOrSpoofedPayloadCannotSetActorInstructionsOrAssignment(): void
    {
        $u = $this->actor();
        foreach ([['doneBy' => 99], ['doneAt' => '2000-01-01'], ['providerId' => 3], ['notes' => 'Overwrite'], ['complete' => 'yes'], ['complete' => null], ['workerNotes' => null], ['complete' => true, 'reopen' => true]] as $payload) {
            try {
                $this->controller($u, $this->createMock(EntityManagerInterface::class))->update(12, Request::create('/', 'PATCH', content: json_encode($payload)));
                self::fail('Payload should be rejected');
            } catch (BadRequestHttpException) { self::assertTrue(true); }
        }
    }

    public function testMobileHttpErrorsAreNotConvertedToGeneric500s(): void
    {
        $request = Request::create('/api/mobile/service-jobs');
        $request->attributes->set('_route', 'api_mobile_service_jobs_update');
        $event = new \Symfony\Component\HttpKernel\Event\ExceptionEvent(
            $this->createMock(\Symfony\Component\HttpKernel\HttpKernelInterface::class), $request,
            \Symfony\Component\HttpKernel\HttpKernelInterface::MAIN_REQUEST,
            new AccessDeniedHttpException('Not your assignment'),
        );
        (new \App\EventListener\ApiExceptionListener())->onKernelException($event);
        self::assertNull($event->getResponse(), 'Symfony must preserve the original 403 status.');
    }

    public function testUtcTimestampRoundTripUnderCancunDefaultTimezone(): void
    {
        $previous = date_default_timezone_get(); date_default_timezone_set('America/Cancun');
        try {
            $type = new ServiceJobUtcDateTimeType(); $platform = new MySQL80Platform();
            $value = new \DateTimeImmutable('2026-12-04 14:35:00', new \DateTimeZone('America/Cancun'));
            self::assertSame('2026-12-04 19:35:00', $type->convertToDatabaseValue($value, $platform));
            self::assertSame('2026-12-04T19:35:00+00:00', $type->convertToPHPValue('2026-12-04 19:35:00', $platform)->format('c'));
        } finally {date_default_timezone_set($previous);}
    }
}

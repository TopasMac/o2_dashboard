<?php

namespace App\Tests\Controller;

use App\Controller\Api\HKCleaningsWriteController;
use App\Entity\{Employee, HKCleanings, Unit, User};
use App\Service\{CleaningCityScopeService, HKCleaningCancellation, HKCleaningManager};
use Doctrine\ORM\{EntityManagerInterface, EntityRepository};
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\ContainerBuilder;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Security\Core\Authentication\Token\Storage\TokenStorage;
use Symfony\Component\Security\Core\Authentication\Token\UsernamePasswordToken;
use Symfony\Component\Security\Core\Authorization\AuthorizationCheckerInterface;

final class HKCleaningCompletionActorTest extends TestCase
{
    public function testAdminCompletionCannotForgeTheActorAndUsesDefaultPerformer(): void
    {
        $cleaning = (new HKCleanings())->setUnit((new Unit())->setCity('Playa del Carmen'))->setCity('Playa del Carmen');
        if ($cleaning->getUnit()) (new \ReflectionProperty(Unit::class, 'id'))->setValue($cleaning->getUnit(), 7);
        $admin = (new User())->setRoles(['ROLE_ADMIN']);
        $rosario = (new Employee())->setShortName('Rosario');
        [$controller, $manager, $em] = $this->controller($cleaning, $admin);
        $manager->expects(self::once())->method('completionEmployee')->with($cleaning, null)->willReturn($rosario);
        $manager->expects(self::once())->method('completeCleaning')->with($cleaning, $rosario, $admin, true)->willReturn([]);
        $controller->updateCleaning(42, new Request(content: '{"status":"done","doneByUserId":999}'), $this->createMock(HKCleaningCancellation::class));
    }

    public function testCleanerCompletionRecordsAuthenticatedUserAndKeepsSelfAuthorization(): void
    {
        $employee = (new Employee())->setShortName('Jovita')->setArea('Cleaner')->setCity('Tulum');
        $user = (new User())->setRoles(['ROLE_EMPLOYEE'])->setEmployee($employee);
        $cleaning = (new HKCleanings())->setCity('Tulum');
        [$controller, $manager] = $this->controller($cleaning, $user);
        $manager->expects(self::once())->method('completionEmployee')->with($cleaning, $employee)->willReturn($employee);
        $manager->expects(self::once())->method('completeCleaning')->with($cleaning, $employee, $user, true)->willReturn([]);
        $controller->markDone(42, new Request(content: '{}'));
    }

    public function testCompletedRetryDoesNotReplaceHistoricalActor(): void
    {
        $cleaning = (new HKCleanings())->setCity('Tulum')->setStatus('done');
        $admin = (new User())->setRoles(['ROLE_ADMIN']);
        [$controller, $manager] = $this->controller($cleaning, $admin);
        $manager->expects(self::never())->method('completionEmployee');
        $manager->expects(self::once())->method('completeCleaning')->with($cleaning, null, $admin, false)->willReturn([]);
        $controller->markDone(42, new Request(content: '{}'));
    }

    public function testChecklistPassesTheActualUserSeparatelyFromTheEmployee(): void
    {
        $employee = (new Employee())->setArea('Cleaner')->setCity('Tulum');
        $user = (new User())->setRoles(['ROLE_EMPLOYEE'])->setEmployee($employee);
        $cleaning = (new HKCleanings())->setCity('Tulum');
        [$controller, $manager] = $this->controller($cleaning, $user);
        $manager->expects(self::once())->method('completeWithChecklist')->with($cleaning, $employee, [], 'Notes', [], $user)->willReturn([]);
        $response = $controller->submitChecklist(42, new Request(request: ['checklistData' => '[]', 'notes' => 'Notes']));
        self::assertSame(200, $response->getStatusCode());
    }

    public function testBulkControllerReceivesAndPassesTheAuthenticatedUser(): void
    {
        $actor = (new User())->setRoles(['ROLE_ADMIN']);
        $manager = $this->createMock(HKCleaningManager::class);
        $manager->expects(self::once())->method('bulkCreate')->with(self::callback(
            static fn ($items) => count($items) === 1 && $items[0]['status'] === 'done'
        ), true, $actor)->willReturn(['created' => 1]);
        $controller = new \App\Controller\HKCleaningController($manager,
            $this->createMock(\Doctrine\DBAL\Connection::class),
            $this->createMock(\App\Service\HKCleaningRateResolver::class));
        $response = $controller->bulk(new Request(content: '{"items":[{"unitId":7,"status":"done"}]}'), $actor);
        self::assertSame(200, $response->getStatusCode());
        self::assertTrue(json_decode($response->getContent(), true)['ok']);
    }

    public function testOnlyCompleterCanReviseNotesUntilReported(): void
    {
        $employee = (new Employee())->setArea('Cleaner')->setCity('Tulum')->setPlatformEnabled(true);
        $user = (new User())->setRoles(['ROLE_EMPLOYEE'])->setEmployee($employee);
        (new \ReflectionProperty(Employee::class, 'id'))->setValue($employee, 7);
        (new \ReflectionProperty(User::class, 'id'))->setValue($user, 8);
        $cleaning = (new HKCleanings())->setCity('Tulum')->setStatus('done')->setDoneByUser($user);
        $list = (new \App\Entity\HKCleaningChecklist())->setCleaner($employee)->setChecklistData(['bed' => true]);
        [$controller, , $em] = $this->controller($cleaning, $user);
        $em->getRepository(\App\Entity\HKCleaningChecklist::class)->method('findOneBy')->willReturn($list);
        $em->expects(self::once())->method('flush');
        self::assertSame(200, $controller->workerNotes(42, new Request(content: '{"notes":" Edited "}'))->getStatusCode());
        self::assertSame('Edited', $list->getCleaningNotes());
        self::assertSame(['bed' => true], $list->getChecklistData());
        $request = new Request(content: '{"notes":"Overwrite"}');
        $cleaning->setDoneByUser(null);
        self::assertSame(403, $controller->workerNotes(42, $request)->getStatusCode());
        $cleaning->setDoneByUser(new User());
        self::assertSame(403, $controller->workerNotes(42, $request)->getStatusCode());
        $cleaning->setDoneByUser($user);
        $employee->setPlatformEnabled(false);
        self::assertSame(403, $controller->workerNotes(42, $request)->getStatusCode());
        $employee->setPlatformEnabled(true);
        $cleaning->setReportStatus('reported');
        self::assertSame(409, $controller->workerNotes(42, $request)->getStatusCode());
        self::assertSame(409, $controller->saveChecklistDraft(42, $request)->getStatusCode());
        self::assertSame(409, $controller->submitChecklist(42, $request)->getStatusCode());
        self::assertSame('Edited', $list->getCleaningNotes());
    }

    private function controller(HKCleanings $cleaning, User $user): array
    {
        $repo = $this->createMock(EntityRepository::class);
        $repo->method('find')->willReturn($cleaning);
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('getRepository')->willReturn($repo);
        $em->method('find')->with(HKCleanings::class, self::anything(), \Doctrine\DBAL\LockMode::PESSIMISTIC_WRITE)->willReturn($cleaning);
        $connection = $this->createMock(\Doctrine\DBAL\Connection::class);
        $connection->method('transactional')->willReturnCallback(static fn ($callback) => $callback());
        $em->method('getConnection')->willReturn($connection);
        $manager = $this->createMock(HKCleaningManager::class);
        $controller = new HKCleaningsWriteController($em, $manager, new CleaningCityScopeService());
        $storage = new TokenStorage();
        $storage->setToken(new UsernamePasswordToken($user, 'test', $user->getRoles()));
        $authorization = $this->createMock(AuthorizationCheckerInterface::class);
        $authorization->method('isGranted')->willReturnCallback(static fn ($role) => $user->isAdmin() || in_array($role, $user->getRoles(), true));
        $container = new ContainerBuilder();
        $container->set('security.token_storage', $storage);
        $container->set('security.authorization_checker', $authorization);
        $controller->setContainer($container);
        return [$controller, $manager, $em];
    }
}

<?php
namespace App\Tests\Controller;

use App\Controller\Api\HKCleaningsReconcileController;
use App\Entity\HKCleanings;
use App\Service\HKCleaningCancellation;
use App\Service\HKCleaningManager;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\ORM\EntityRepository;
use PHPUnit\Framework\TestCase;
use Symfony\Component\DependencyInjection\ContainerBuilder;
use Symfony\Component\HttpFoundation\Request;

final class HKReconciliationStatusTest extends TestCase
{
    public function testReopeningPendingPreservesCostsAndDoesNotCreateAccountingEntries(): void
    {
        $hk = (new HKCleanings())->setCity('Playa del Carmen')->setStatus('cancelled')->setReportStatus('reported')->setCleaningCost('300.00');
        [$controller, $em, $cancellation, $manager] = $this->dependencies($hk);
        $manager->expects(self::never())->method('completeCleaning');
        $cancellation->expects(self::never())->method('setCancelled');
        $response = $controller->changeStatus(42, new Request(content: '{"status":"pending"}'), $em, $cancellation, $manager);
        self::assertSame(200, $response->getStatusCode());
        self::assertSame('pending', $hk->getStatus());
        self::assertSame('pending', $hk->getReportStatus());
        self::assertSame('300.00', $hk->getCleaningCost());
    }

    public function testReportingCancelledWorkExplicitlyCompletesIt(): void
    {
        $hk = (new HKCleanings())->setCity('Playa del Carmen')->setStatus('cancelled')->setReportStatus('pending');
        [$controller, $em, $cancellation, $manager] = $this->dependencies($hk);
        $manager->expects(self::once())->method('completeCleaning')->with($hk, null, null, true)->willReturnCallback(function ($cleaning) {
            self::assertSame('reported', $cleaning->getReportStatus());
            $cleaning->setStatus('done');
            return [];
        });
        $controller->changeStatus(42, new Request(content: '{"status":"reported"}'), $em, $cancellation, $manager);
        self::assertSame('done', $hk->getStatus());
    }

    public function testStaleReopeningCannotOverwriteAChangedCleaning(): void
    {
        [$controller, $em, $cancellation, $manager] = $this->dependencies((new HKCleanings())->setCity('Playa del Carmen')->setStatus('done'));
        $manager->expects(self::never())->method('completeCleaning');
        $em->expects(self::never())->method('wrapInTransaction');
        self::assertSame(409, $controller->changeStatus(42, new Request(content: '{"status":"pending"}'), $em, $cancellation, $manager)->getStatusCode());
    }

    public function testTulumDoneCanBeSelectedIndependentlyOfReported(): void
    {
        $hk = (new HKCleanings())->setCity('Tulum')->setStatus('pending')->setReportStatus('needs_review');
        [$controller, $em, $cancellation, $manager] = $this->dependencies($hk);
        $manager->expects(self::once())->method('completeCleaning')->willReturnCallback(function ($row) {
            $row->setStatus('done');
            return [];
        });
        $response = $controller->changeStatus(42, new Request(content: '{"status":"done","previous_status":"pending"}'), $em, $cancellation, $manager);
        self::assertSame(200, $response->getStatusCode());
        self::assertSame('done', $hk->getStatus());
        self::assertSame('pending', $hk->getReportStatus());
    }

    public function testCombinedSaveEditsTheExistingNoteAndPreservesBlankLaundry(): void
    {
        $hk = (new HKCleanings())->setCity('Tulum')->setStatus('done')->setReportStatus('reported')
            ->setCheckoutDate(new \DateTimeImmutable('2026-12-01'))->setCleaningCost('300.00');
        (new \ReflectionProperty($hk, 'id'))->setValue($hk, 42);
        $note = (new \App\Entity\HKCleaningsReconNotes())->setResolution('Original');
        [$controller, $em, , $manager] = $this->dependencies($hk, $note);
        $db = $this->createMock(\Doctrine\DBAL\Connection::class);
        $db->method('transactional')->willReturnCallback(static fn ($callback) => $callback());
        $em->method('getConnection')->willReturn($db);
        $manager->expects(self::never())->method('completeCleaning');
        $request = new Request(content: json_encode([
            'row_status' => 'reported', 'previous_status' => 'reported', 'cleaning_cost' => '325',
            'laundry_cost' => null, 'notes' => 'Updated', 'note_changed' => true,
        ]));
        self::assertSame(200, $controller->update(42, $request, $em, $manager)->getStatusCode());
        self::assertSame('325.00', $hk->getCleaningCost());
        self::assertNull($hk->getLaundryCost());
        self::assertSame('Updated', $note->getResolution());
    }

    private function dependencies(HKCleanings $hk, ?\App\Entity\HKCleaningsReconNotes $note = null): array
    {
        $em = $this->createMock(EntityManagerInterface::class);
        $repo = $this->createMock(EntityRepository::class);
        $repo->method('find')->willReturn($hk);
        $repo->method('findOneBy')->willReturn($note);
        $em->method('getRepository')->willReturn($repo);
        $em->method('wrapInTransaction')->willReturnCallback(static fn ($callback) => $callback());
        $controller = new HKCleaningsReconcileController();
        $container = new ContainerBuilder();
        $container->set('security.token_storage', new \Symfony\Component\Security\Core\Authentication\Token\Storage\TokenStorage());
        $checker = $this->createStub(\Symfony\Component\Security\Core\Authorization\AuthorizationCheckerInterface::class);
        $checker->method('isGranted')->willReturn(true);
        $container->set('security.authorization_checker', $checker);
        $controller->setContainer($container);
        return [$controller, $em, $this->createMock(HKCleaningCancellation::class), $this->createMock(HKCleaningManager::class)];
    }
}

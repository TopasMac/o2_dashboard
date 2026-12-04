<?php

declare(strict_types=1);

namespace App\Tests\Controller;

use App\Controller\Api\NotificationController;
use App\Entity\User;
use App\Service\{NotificationClock, NotificationImporter, NotificationStore};
use App\Tests\Support\NotificationDatabase;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;

final class NotificationControllerTest extends TestCase
{
    private function request(mixed $body, string $contentType = 'application/json'): Request
    {
        return Request::create('/api/notifications/state', 'POST', server: ['CONTENT_TYPE' => $contentType], content: is_string($body) ? $body : json_encode($body));
    }

    public function testIntakeRejectsMalformedAndOversizedInputWithoutWrites(): void
    {
        $db = NotificationDatabase::create(); $store = new NotificationStore($db, new NotificationClock());
        $controller = new NotificationController(); $importer = new NotificationImporter($store, 1);
        foreach ([['{', 400, 'application/json'], [[], 400, 'application/json'], ['null', 400, 'application/json'], [str_repeat('x', 16385), 413, 'application/json'], [[], 415, 'text/plain']] as [$body, $status, $type]) {
            self::assertSame($status, $controller->import($this->request($body, $type), $importer)->getStatusCode());
        }
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM notification'));
    }

    public function testStateRejectsSpoofingAndInvalidBatchesAndDoesNotReadOnListing(): void
    {
        $db = NotificationDatabase::create(); $store = new NotificationStore($db, new NotificationClock());
        $controller = new NotificationController();
        $id = (new NotificationImporter($store, 1))->import(NotificationDatabase::payload())[1]['id'];
        $actor = new User(); (new \ReflectionProperty(User::class, 'id'))->setValue($actor, 1);
        $other = new User(); (new \ReflectionProperty(User::class, 'id'))->setValue($other, 2);
        foreach ([['action' => 'read', 'ids' => [$id], 'user_id' => 2], ['action' => 'read', 'ids' => []], ['action' => 'resolve', 'ids' => [$id]], ['action' => 'read', 'ids' => ["$id"]], ['action' => 'read', 'ids' => [0]], ['action' => 'read', 'ids' => array_fill(0, 201, $id)], ['action' => 'read', 'ids' => (object) ['a' => $id]]] as $body) {
            self::assertSame(400, $controller->state($this->request($body), $actor, $store)->getStatusCode());
        }
        self::assertSame(404, $controller->state($this->request(['action' => 'read', 'ids' => [$id, 999]]), $actor, $store)->getStatusCode());
        self::assertSame(404, $controller->state($this->request(['action' => 'read', 'ids' => [$id]]), $other, $store)->getStatusCode());
        $response = $controller->index(Request::create('/api/notifications'), $actor, $store);
        self::assertSame(1, json_decode($response->getContent(), true)['unread_count']);
        self::assertStringContainsString('no-store', $response->headers->get('Cache-Control'));
        self::assertSame(200, $controller->state($this->request(['action' => 'read', 'ids' => [$id, $id]]), $actor, $store)->getStatusCode());
        self::assertSame(0, json_decode($controller->index(Request::create('/api/notifications'), $actor, $store)->getContent(), true)['unread_count']);
        foreach (['?view=all', '?limit=101', '?page=0', '?page[]=1', '?view[]=active', '?user_id=2'] as $query) {
            self::assertSame(400, $controller->index(Request::create('/api/notifications'.$query), $actor, $store)->getStatusCode());
        }
    }
}

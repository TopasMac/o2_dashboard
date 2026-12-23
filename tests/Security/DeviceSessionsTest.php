<?php

namespace App\Tests\Security;

use App\Entity\Employee;
use App\Entity\User;
use App\Security\DeviceSessions;
use Doctrine\DBAL\DriverManager;
use Doctrine\DBAL\Schema\Schema;
use DoctrineMigrations\Version20261223000100;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

final class DeviceSessionsTest extends TestCase
{
    private DeviceSessions $sessions;
    private User $user;
    private \Doctrine\DBAL\Connection $db;

    protected function setUp(): void
    {
        require_once dirname(__DIR__, 2).'/migrations/Version20261223000100.php';
        $db = $this->db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $migration = new Version20261223000100($db, new NullLogger());
        $migration->up(new Schema());
        foreach ($migration->getSql() as $sql) {
            $db->executeStatement($sql->getStatement());
        }
        $this->sessions = new DeviceSessions($db, 7, hash('sha256', 'once'));
        $this->user = (new User())->setEmail('test@example.invalid')->setPassword('hash')->setRoles(['ROLE_ADMIN']);
        (new \ReflectionProperty(User::class, 'id'))->setValue($this->user, 7);
    }

    public function testOnlyActivityResetsMobileDeadline(): void
    {
        $id = $this->sessions->issue($this->user, 'app', '', 'phone', 100);
        self::assertTrue($this->sessions->valid($id, $this->user, 259299));
        self::assertFalse($this->sessions->valid($id, $this->user, 259300));
        $id = $this->sessions->issue($this->user, 'app', '', 'phone', 100);
        $this->sessions->touch($id, 200);
        self::assertTrue($this->sessions->valid($id, $this->user, 259300));
        self::assertFalse($this->sessions->valid($id, $this->user, 259400));
    }

    public function testTrustAndRevocation(): void
    {
        self::assertNull($this->sessions->issue($this->user, 'desktop', 'bad', 'Mac', 1));
        $id = $this->sessions->issue($this->user, 'desktop', 'once', 'Mac', 1);
        self::assertTrue($this->sessions->valid($id, $this->user, 99999999));
        self::assertNull($this->sessions->issue($this->user, 'desktop', 'once', 'Mac', 2));
        $this->sessions->revoke($id);
        self::assertFalse($this->sessions->valid($id, $this->user, 3));
    }

    public function testReplacementRequiresNewCodeAndMatchingOwner(): void
    {
        $original = $this->sessions->issue($this->user, 'desktop', 'once', 'Mac', 1);
        $other = new DeviceSessions($this->db, 9, hash('sha256', 'next'));
        self::assertNull($other->issue($this->user, 'desktop', 'next', 'Mac', 2));
        $next = new DeviceSessions($this->db, 7, hash('sha256', 'next'));
        $replacement = $next->issue($this->user, 'desktop', 'next', 'Mac', 3, 'secret');
        self::assertFalse($next->valid($original, $this->user, 4));
        self::assertSame(7, $next->identify($replacement, 'secret', 'desktop'));
        self::assertNull($next->identify($replacement, 'secret', 'app'));
        self::assertNull($next->identify($replacement, 'wrong', 'desktop'));
    }

    public function testCleanerAndCredentialChanges(): void
    {
        $this->user->setRoles(['ROLE_EMPLOYEE']);
        self::assertNull($this->sessions->issue($this->user, 'app', '', '', 1));
        $employee = (new Employee())->setArea('Cleaner')->setStatus('Active')->setPlatformEnabled(true);
        $this->user->setEmployee($employee);
        $id = $this->sessions->issue($this->user, 'app', '', '', 1);
        self::assertTrue($this->sessions->valid($id, $this->user, 2));
        $this->user->setPassword('changed');
        self::assertFalse($this->sessions->valid($id, $this->user, 3));
        $id = $this->sessions->issue($this->user, 'app', '', '', 4);
        $employee->setPlatformEnabled(false);
        self::assertFalse($this->sessions->valid($id, $this->user, 5));
    }
}

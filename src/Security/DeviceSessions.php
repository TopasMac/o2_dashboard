<?php

namespace App\Security;

use App\Entity\User;
use App\Service\MobileServiceJobAccess;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

final class DeviceSessions
{
    private const IDLE = 72 * 3600;

    public function __construct(
        private Connection $db,
        #[Autowire('%env(int:TRUSTED_DESKTOP_USER_ID)%')] private int $owner,
        #[Autowire('%env(TRUSTED_DESKTOP_CODE_SHA256)%')] private string $enrollmentHash,
    ) {}

    private function eligible(User $user, string $kind): bool
    {
        if (!$user->isEnabled() || $user->hasRole('ROLE_POWER_AUTOMATE')) return false;
        if ($kind === 'desktop') return $user->isAdmin() && $this->owner > 0 && $user->getId() === $this->owner;
        if ($kind !== 'app') return false;
        try {
            (new MobileServiceJobAccess())->assertActor($user);
            return true;
        } catch (AccessDeniedHttpException) {
            return false;
        }
    }

    private function fingerprint(User $user): string
    {
        return hash('sha256', serialize([$user->getPassword(), $user->getEmail(), $user->getRoles()]));
    }

    public function issue(User $user, string $kind, string $code, string $device, int $now, string $secret = ''): ?string
    {
        if (!$this->eligible($user, $kind)) return null;
        $desktop = $kind === 'desktop';
        if ($desktop && (!$code || !hash_equals($this->enrollmentHash, hash('sha256', $code)))) return null;
        $id = bin2hex(random_bytes(16));
        try {
            $this->db->transactional(function () use ($desktop, $user, $id, $device, $kind, $secret, $now) {
                if ($desktop) {
                    $this->db->insert('used_desktop_enrollment', ['digest' => $this->enrollmentHash]);
                    $this->db->delete('device_session', ['desktop_owner' => $user->getId()]);
                } else {
                    $this->db->executeStatement("DELETE FROM device_session WHERE kind = 'app' AND last_active <= ?", [$now - self::IDLE]);
                }
                $this->db->insert('device_session', [
                    'id' => $id, 'user_id' => $user->getId(), 'kind' => $kind,
                    'device' => $device, 'fingerprint' => $this->fingerprint($user),
                    'secret_hash' => hash('sha256', $secret ?: random_bytes(32)),
                    'last_active' => $now, 'desktop_owner' => $desktop ? $user->getId() : null,
                ]);
            });
        } catch (UniqueConstraintViolationException) {
            return null;
        }
        return $id;
    }

    public function valid(string $id, User $user, int $now): bool
    {
        $row = $this->db->fetchAssociative('SELECT * FROM device_session WHERE id = ? AND user_id = ?', [$id, $user->getId()]);
        if (!$row) return false;
        if (!$this->eligible($user, $row['kind']) || !hash_equals($row['fingerprint'], $this->fingerprint($user))
            || ($row['kind'] === 'app' && $row['last_active'] <= $now - self::IDLE)) {
            $this->revoke($id);
            return false;
        }
        return true;
    }

    public function identify(string $id, string $secret, string $kind): ?int
    {
        $row = $this->db->fetchAssociative('SELECT user_id, secret_hash FROM device_session WHERE id = ? AND kind = ?', [$id, $kind]);
        return $row && hash_equals($row['secret_hash'], hash('sha256', $secret)) ? (int) $row['user_id'] : null;
    }

    public function logout(string $id, string $secret, string $kind): bool
    {
        if ($this->identify($id, $secret, $kind) !== null) {
            $this->revoke($id);
        }
        // A failed lookup by kind or secret alone cannot establish revocation.
        return false === $this->db->fetchOne('SELECT 1 FROM device_session WHERE id = ?', [$id]);
    }

    public function touch(string $id, int $now): void
    {
        $this->db->executeStatement("UPDATE device_session SET last_active = ? WHERE id = ? AND last_active < ? AND (kind = 'desktop' OR last_active > ?)", [$now, $id, $now, $now - self::IDLE]);
    }

    public function revoke(string $id): void
    {
        $this->db->delete('device_session', ['id' => $id]);
    }

    public function devices(): array
    {
        return $this->db->fetchAllAssociative("SELECT s.id, u.email, s.kind, s.device, s.last_active
            FROM device_session s JOIN user u ON u.id = s.user_id
            WHERE s.kind = 'desktop' OR s.last_active > ? ORDER BY s.last_active DESC", [time() - self::IDLE]);
    }
}

<?php

namespace App\Tests\Support;

use App\Service\{NotificationClock, NotificationImporter, NotificationStore};
use Doctrine\DBAL\{Connection, DriverManager};

/** Entirely synthetic, in-memory fixtures; never reads local owners2_dev. */
final class NotificationDatabase
{
    public static function create(): Connection
    {
        $db = DriverManager::getConnection(['driver' => 'pdo_sqlite', 'memory' => true]);
        $db->executeStatement('PRAGMA foreign_keys = ON');
        $db->executeStatement('CREATE TABLE user (id INTEGER PRIMARY KEY, roles TEXT NOT NULL, is_enabled INTEGER NOT NULL)');
        $db->executeStatement('CREATE TABLE notification (id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, notification_type TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL, message TEXT NOT NULL, priority TEXT NOT NULL, action_url TEXT, action_label TEXT, payload TEXT NOT NULL, email_received_at TEXT NOT NULL, received_at TEXT NOT NULL, UNIQUE(source, notification_type, external_id))');
        $db->executeStatement('CREATE TABLE notification_user_state (notification_id INTEGER NOT NULL REFERENCES notification(id) ON DELETE RESTRICT, user_id INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE, read_at TEXT, archived_at TEXT, auto_archive_at TEXT NOT NULL, PRIMARY KEY(notification_id,user_id))');
        foreach ([1 => ['ROLE_ADMIN'], 2 => ['ROLE_ADMIN'], 3 => ['ROLE_MANAGER'], 4 => ['ROLE_ADMIN', 'ROLE_POWER_AUTOMATE']] as $id => $roles) {
            $db->insert('user', ['id' => $id, 'roles' => json_encode($roles), 'is_enabled' => 1]);
        }
        return $db;
    }

    public static function withRatings(): Connection
    {
        $db = self::create();
        $db->executeStatement('CREATE TABLE unit (id INTEGER PRIMARY KEY, unit_name TEXT UNIQUE)');
        $db->executeStatement('CREATE TABLE reviews_airbnb_rating (
            id INTEGER PRIMARY KEY, airbnb_review_id TEXT UNIQUE NOT NULL, unit_name TEXT NOT NULL,
            unit_id INTEGER REFERENCES unit(id), guest_name TEXT, rating INTEGER NOT NULL,
            date TEXT NOT NULL, url TEXT NOT NULL, check_in TEXT, check_out TEXT, CHECK(check_out > check_in)
        )');
        return $db;
    }

    public static function payload(string $id = '9900000000000000001'): array
    {
        return ['source' => 'airbnb', 'notification_type' => 'review_received', 'external_id' => $id,
            'guest_name' => 'Synthetic Guest', 'unit_name' => 'Synthetic_Unit', 'booking_dates' => '15–27 Nov',
            'action_url' => 'https://www.airbnb.com/hosting/reviews/'.$id.'/edit', 'received_at' => '2026-11-29T06:38:35+00:00'];
    }
}

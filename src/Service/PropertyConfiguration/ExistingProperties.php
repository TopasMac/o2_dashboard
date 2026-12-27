<?php

declare(strict_types=1);

namespace App\Service\PropertyConfiguration;

use Doctrine\DBAL\Connection;

/** Preview by default. Import the pilot before generating suggestions. */
final class ExistingProperties
{
    public function __construct(private readonly Connection $db) {}

    public function run(bool $apply = false, ?string $expected = null): array
    {
        return $this->db->transactional(function () use ($apply,$expected) {
            if ($apply && (PHP_SAPI !== 'cli' || !$this->db->fetchOne("SELECT 1 FROM unit_layout l JOIN condo_configuration c
                ON c.condo_id=3 WHERE l.unit_id=1 AND l.state='configured' FOR UPDATE"))) {
                throw new \LogicException('Transfer the reviewed pilot first.');
            }
            $store = new ConfigurationStore($this->db);
            $plans = [];
            $report = (new LayoutSuggestions($this->db,$store))->run($apply,static function ($id,$plan) use (&$plans) {
                $plans[$id] = $plan;
            });
            $report['condos'] = $this->db->fetchFirstColumn('SELECT c.id FROM condo c
                LEFT JOIN condo_configuration x ON x.condo_id=c.id WHERE x.condo_id IS NULL ORDER BY c.id'.($apply ? ' FOR UPDATE' : ''));
            $report['digest'] = hash('sha256',json_encode([$report,$plans],JSON_THROW_ON_ERROR));
            if ($apply) {
                if (!hash_equals($report['digest'],$expected ?? '')) throw new \LogicException('Backfill preview changed.');
                foreach ($report['condos'] as $id) $store->saveCondo($id,0,[],[],null);
            }
            return $report;
        });
    }
}

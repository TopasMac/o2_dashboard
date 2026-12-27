<?php

declare(strict_types=1);

namespace App\Service\Storage;

use Symfony\Bundle\FrameworkBundle\Routing\Attribute\AsRoutingConditionService;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

#[AsRoutingConditionService('property_dashboard')]
final class PropertyDashboard
{
    public function __construct(
        #[Autowire('%kernel.environment%')] private readonly string $environment,
        #[Autowire('%env(HAUSIN_PRODUCTION_MEDIA)%')] private readonly string $flag,
        #[Autowire('%env(HAUSIN_PROPERTY_DATABASE)%')] private readonly string $database,
    ) {}

    public function enabled(): bool
    {
        return $this->environment === 'dev' || ($this->environment === 'prod' && $this->flag === '1'
            && !in_array($this->database,['','owners2_dev','unit_fixture'],true));
    }
}

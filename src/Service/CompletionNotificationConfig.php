<?php
namespace App\Service;

use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\Dotenv\Dotenv;

final class CompletionNotificationConfig
{
    public function __construct(
        #[Autowire('%kernel.project_dir%')] private string $projectDir,
        #[Autowire('%kernel.environment%')] public readonly string $environment,
    ) {}

    public function values(): array
    {
        $file = match ($this->environment) {
            'dev' => $this->projectDir.'/.env.powerautomate.local',
            'prod' => '/etc/owners2/completion-notifications.env',
            default => null,
        };
        if ($file === null || !is_readable($file)) return [];
        return is_file($file) ? (new Dotenv())->parse(file_get_contents($file), $file) : [];
    }

    public function payloadEnvironment(): string
    {
        return $this->environment === 'prod' ? 'production' : 'local';
    }

    public function enabled(): bool { return ($this->values()['HAUSIN_PA_ENABLED'] ?? '') === '1'; }
}

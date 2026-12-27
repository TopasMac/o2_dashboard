<?php
namespace App\Communications;

final class WebsiteAccess
{
    /** Hosted forms stay closed until a test address or the explicit public mode is configured. */
    public static function restriction(string $environment, string $setting): ?string
    {
        if (in_array($environment,['dev','test'],true) || $setting === 'public') {
            return null;
        }
        return filter_var($setting,FILTER_VALIDATE_EMAIL) ? strtolower($setting) : '';
    }
}

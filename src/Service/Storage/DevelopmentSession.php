<?php

declare(strict_types=1);

namespace App\Service\Storage;

use Aws\Credentials\Credentials;
use LogicException;
use RuntimeException;
use Symfony\Component\DependencyInjection\Attribute\Exclude;

#[Exclude]
final class DevelopmentSession
{
    public static function open(): DevelopmentS3
    {
        $base = dirname(__DIR__, 3).'/var/private/media-auth';
        $profile = parse_ini_file($base.'/config', true, INI_SCANNER_RAW);
        if (($profile['profile hausin-media-source']['login_session'] ?? null) !== 'arn:aws:iam::147997122630:user/antonio.admin') {
            throw new LogicException('Expected antonio.admin in the HausIn account. No AWS requests sent.');
        }
        $process = proc_open([dirname(__DIR__, 3).'/var/private/aws-cli/aws','sts','assume-role',
            '--role-arn','arn:aws:iam::147997122630:role/HausInPropertyMedia-development',
            '--role-session-name','HausInMediaDevelopment','--duration-seconds','900','--region','us-east-2',
            '--profile','hausin-media-source','--output','json','--no-cli-pager'],
            [1=>['pipe','w'],2=>['pipe','w']], $streams, null, [
            'HOME'=>getenv('HOME'), 'PATH'=>'/usr/bin:/bin:/opt/homebrew/bin',
            'AWS_CONFIG_FILE'=>$base.'/config','AWS_SHARED_CREDENTIALS_FILE'=>$base.'/unused',
            'AWS_LOGIN_CACHE_DIRECTORY'=>$base.'/cache','AWS_EC2_METADATA_DISABLED'=>'true',
            'AWS_IGNORE_CONFIGURED_ENDPOINT_URLS'=>'true',
        ]);
        $json = stream_get_contents($streams[1]);
        $error = stream_get_contents($streams[2]);
        fclose($streams[1]);
        fclose($streams[2]);
        if (proc_close($process) !== 0) {
            throw new RuntimeException(str_contains($error, 'AccessDenied') ? 'Role assumption denied. Check MFA and trust.' : 'AWS source session unavailable. Sign in first.');
        }
        $session = json_decode($json, true, 16, JSON_THROW_ON_ERROR);
        DevelopmentS3::checkIdentity($session['AssumedRoleUser']['Arn']);
        $c = $session['Credentials'];
        return DevelopmentS3::connect(new Credentials($c['AccessKeyId'], $c['SecretAccessKey'], $c['SessionToken'], strtotime($c['Expiration'])));
    }
}

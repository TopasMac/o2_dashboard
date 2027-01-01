<?php

use App\Communications\AdministrationGraph;
use Symfony\Component\HttpClient\HttpClient;

require dirname(__DIR__).'/vendor/autoload.php';
try {
    $http = HttpClient::create(['max_duration' => 20]);
    $token = AdministrationGraph::authenticate($http, getenv('HOME').'/.config/hausin/email-automation');
    echo "Certificate authentication succeeded.\n";
    AdministrationGraph::utilities($http, $token);
    echo "Administration Accounting/Utilities folder verified. No messages requested.\n";
} catch (Throwable $e) {
    fwrite(STDERR, 'Verification failed: '.get_class($e).' ('.(int) $e->getCode().")\n");
    exit(1);
}

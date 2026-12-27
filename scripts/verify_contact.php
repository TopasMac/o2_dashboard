<?php
use App\Communications\ContactGraph;
use Symfony\Component\HttpClient\HttpClient;

require dirname(__DIR__).'/vendor/autoload.php';
try {
    $http = HttpClient::create(['max_duration'=>20]);
    $token = ContactGraph::authenticate($http, getenv('HOME').'/.config/hausin/graph');
    echo "Token acquired.\n";
    ContactGraph::verify($http, $token);
    echo "Contact Inbox verified.\n";
} catch (Throwable $e) {
    fwrite(STDERR, 'Verification failed. '.get_class($e).' ('.(int)$e->getCode().")\n");
    exit(1);
}

#!/bin/bash
# macOS Docker Desktop only. Never uses the application connection.
set -eu
cd "$(dirname "$0")/.."
case "${1:-}" in
  "") export REHEARSE_MEDIA=no ;;
  --release)
    test "$#" = 2
    export REHEARSE_MEDIA=release
    export RELEASE_FIXTURE="$2"
    ;;
  --media) export REHEARSE_MEDIA=yes ;;
  *) exit 2 ;;
esac
ctx=$(docker context show)
checkctx() { test "$(docker context show)" = "$ctx" && test "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" = "unix://$HOME/.docker/run/docker.sock"; }
checkctx
label=$(uuidgen)
export MYSQL_PASSWORD=$(uuidgen)
id=$(docker create --pull=never --label "hausin.test=$label" --tmpfs /var/lib/mysql:rw,size=600m -p 127.0.0.1::3306 -e MYSQL_RANDOM_ROOT_PASSWORD=yes -e MYSQL_USER=fixture -e MYSQL_PASSWORD -e MYSQL_DATABASE=unit_fixture mysql:8.0.43)
cleanup_fixture() {
 checkctx || exit 1
 test "$(docker inspect -f '{{.Id}} {{index .Config.Labels "hausin.test"}} {{range .Mounts}}{{if ne .Type "tmpfs"}}unsafe{{end}}{{end}} {{index .HostConfig.Tmpfs "/var/lib/mysql"}}' "$id")" = "$id $label  rw,size=600m" || { docker inspect -f '{{json .Mounts}}' "$id"; exit 1; }
 docker rm -f "$id"
 test -z "$(docker ps -aq --filter "label=hausin.test=$label")"
 echo "cleanup verified"
}
trap cleanup_fixture EXIT
echo "$ctx $id $label"
docker inspect -f '{{json .Mounts}} {{json .HostConfig.Tmpfs}}' "$id"
docker start "$id"
export FIXTURE_PORT=$(docker inspect -f '{{(index (index .NetworkSettings.Ports "3306/tcp") 0).HostPort}}' "$id")
php -r '
require "vendor/autoload.php";
$port=(int)getenv("FIXTURE_PORT");
if ($port<1024 || $port===3308) exit(2);
for($i=0;$i<60;$i++){
try {
$db=Doctrine\DBAL\DriverManager::getConnection(["driver"=>"pdo_mysql","host"=>"127.0.0.1","port"=>$port,"user"=>"fixture","password"=>getenv("MYSQL_PASSWORD"),"dbname"=>"unit_fixture"]);
if ($db->fetchOne("SELECT DATABASE()")!=="unit_fixture" || $db->fetchAllAssociative("SHOW TABLES")) exit(3);
break;
} catch(Throwable $e) {sleep(1);}
}
echo $db->fetchOne("SELECT VERSION()").PHP_EOL;
if (getenv("REHEARSE_MEDIA")==="release") {
    App\Tests\Migration\PropertyReleaseTest::exercise($db,getenv("RELEASE_FIXTURE"));
    exit;
}
if (getenv("REHEARSE_MEDIA")==="yes") {
    App\Tests\Migration\MediaMigrationTest::exercise($db);
    exit;
}
App\Tests\Migration\ConfigurationMigrationTest::exercise($db);
echo "MySQL configuration rehearsal passed\n";'

<?php
namespace App\Communications;

use Doctrine\DBAL\Connection;
use Symfony\Contracts\HttpClient\HttpClientInterface;

final class ContactInbox
{
    private const FIELDS = 'id,subject,from,receivedDateTime,body,isRead';

    public function __construct(private Connection $db) {}

    /** Import one page. True means another page is immediately available. */
    public function page(HttpClientInterface $http, #[\SensitiveParameter] string $token, int $start): bool
    {
        $state = $this->db->fetchAssociative('SELECT * FROM communications_checkpoint WHERE id=1');
        if (!$state) {
            throw new \RuntimeException('Missing Inbox checkpoint.');
        }
        $since = (int) ($state['since_utc'] ?? $start);
        $url = $state['cursor_url'] ?? ContactGraph::DELTA.'?$select='.self::FIELDS.
            '&$filter='.rawurlencode('receivedDateTime ge '.gmdate('Y-m-d\TH:i:s\Z',$since));
        ContactGraph::validateLink($url);
        $options = ['auth_bearer'=>$token, 'max_redirects'=>0,
            'headers'=>['Prefer'=>'IdType="ImmutableId", outlook.body-content-type="text", odata.maxpagesize=25']];
        $response = $http->request('GET',$url,$options);
        if ($response->getStatusCode() !== 200) {
            throw new \RuntimeException('Delta request failed.', $response->getStatusCode());
        }
        $page = $response->toArray(false);
        $more = isset($page['@odata.nextLink']);
        $next = $page['@odata.nextLink'] ?? $page['@odata.deltaLink'] ?? null;
        if (!is_string($next) || $more === isset($page['@odata.deltaLink'])
            || !is_array($page['value'] ?? null) || !array_is_list($page['value'])) {
            throw new \RuntimeException('Malformed delta page.');
        }
        ContactGraph::validateLink($next);
        $updates = [];
        foreach ($page['value'] as $item) {
            if (isset($item['@removed'])) {
                continue; // Outlook moves and deletions must preserve local history.
            }
            $id = $item['id'] ?? null;
            if (!is_string($id) || in_array($id,['','.','..'],true)) {
                throw new \RuntimeException('Invalid message ID.');
            }
            $key = hash('sha256',$id);
            $stored = $this->db->fetchOne('SELECT payload FROM communications_inbox WHERE message_key=?',[$key]);
            $existing = $updates[$key] ?? ($stored === false ? [] : json_decode($stored,true,512,JSON_THROW_ON_ERROR));
            $message = array_replace($existing,$item);
            if (!$this->complete($message)) {
                $lookup = $http->request('GET', ContactGraph::FOLDER.'/messages/'.rawurlencode($id).'?$select='.self::FIELDS,$options);
                if (in_array($lookup->getStatusCode(),[404,410],true)) {
                    continue;
                }
                if ($lookup->getStatusCode() !== 200) {
                    throw new \RuntimeException('Message lookup failed.');
                }
                $message = $lookup->toArray(false);
                if (($message['id'] ?? null) !== $id || !$this->complete($message)) {
                    throw new \RuntimeException('Incomplete message.');
                }
            }
            if (strtotime($message['receivedDateTime']) >= $since) {
                $updates[$key] = array_intersect_key($message,array_flip(explode(',',self::FIELDS)));
            }
        }

        // Claim this exact revision before writing. Any write failure rolls back the cursor too.
        $this->db->transactional(function () use ($state,$next,$since,$updates) {
            if (1 !== $this->db->executeStatement(
                'UPDATE communications_checkpoint SET revision=revision+1, cursor_url=?, since_utc=? WHERE id=1 AND revision=?',
                [$next,$since,$state['revision']])) {
                throw new \RuntimeException('Concurrent Inbox sync.');
            }
            foreach ($updates as $key=>$message) {
                $row = ['payload'=>json_encode($message,JSON_THROW_ON_ERROR),'received_at'=>strtotime($message['receivedDateTime'])];
                $where = ['message_key'=>$key];
                if ($this->db->fetchOne('SELECT 1 FROM communications_inbox WHERE message_key=?',[$key])) {
                    $this->db->update('communications_inbox',$row,$where);
                } else {
                    $this->db->insert('communications_inbox',$where+$row);
                }
            }
        });
        return $more;
    }

    private function complete(array $message): bool
    {
        return is_bool($message['isRead'] ?? null) && is_string($message['body']['content'] ?? null)
            && is_string($message['receivedDateTime'] ?? null) && strtotime($message['receivedDateTime']) !== false
            && array_key_exists('from',$message) && array_key_exists('subject',$message);
    }
}

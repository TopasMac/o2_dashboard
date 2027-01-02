<?php
namespace App\Communications;

use Twig\Environment;
use Twig\Loader\FilesystemLoader;
use Symfony\Contracts\HttpClient\HttpClientInterface;

final class InquiryMail
{
    public const ADDRESS = 'contact@myhausin.com';

    public static function compose(array $data, string $audience): array
    {
        $staff = $audience === 'staff';
        $english = $data['language'] === 'en';
        $t = static fn(string $es,string $en) => $english ? $en : $es;
        $escape = static fn(string $text) => htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE,'UTF-8');
        $proposal = $data['kind'] === 'proposal';
        if ($staff) {
            $subject = $proposal ? $t('Nueva solicitud de propuesta','New proposal request') : $t('Nuevo mensaje','New message');
            if ($data['kind'] === 'broker') {
                $subject = $t('Nueva consulta de broker','New broker inquiry');
            }
            $body = '';
            $labels = ['language'=>$t('Idioma','Language'),'name'=>$t('Nombre','Name'),'email'=>'Email',
                'agency'=>$t('Agencia','Agency'),'interest'=>$t('Interés','Interest'),
                'phone'=>$t('Teléfono','Phone'),'location'=>$t('Ubicación','Location'),'building'=>$t('Edificio','Building'),
                'bedrooms'=>$t('Recámaras','Bedrooms'),'status'=>$t('Estado','Status'),'comments'=>$t('Comentarios','Comments')];
            $values = ['both'=>$t('Ambas ciudades','Both cities'), 'terms'=>$t('Condiciones del programa','Referral terms'),
                'partnership'=>$t('Colaboración','Partnership'), 'studio'=>$t('Estudio','Studio'),'operational'=>$t('En operación','Operational'),
                'pending'=>$t('Por entregar','To be delivered'),'other'=>$t('Otro','Other')];
            foreach ($labels as $key=>$label) {
                $value = $data[$key] ?? '';
                if ($value === '') {
                    continue;
                }
                if (in_array($key,['location','bedrooms','status','interest'],true)) {
                    $value = $values[$value] ?? $value;
                }
                $body .= '<p><strong>'.$label.'</strong><br>'.($key==='phone'?'+':'').nl2br($escape($value)).'</p>';
            }
        } else {
            $subject = $proposal
                ? $t('Recibimos los datos de tu propiedad','We received your property details')
                : $t('Recibimos tu mensaje','We received your message');
            if ($data['kind'] === 'broker') {
                $subject = $t('Gracias por tu interés en colaborar con HausIn','Thank you for your interest in partnering with HausIn');
            } else {
                $subject = 'HausIn | '.$subject;
            }
            return self::confirmation($data, $subject);
        }
        $html = '<!doctype html><html lang="'.$data['language'].'"><body style="margin:0;background:#faf6ef;padding:24px">'.
            '<div style="max-width:540px;margin:auto;background:white;border-top:4px solid #00867f;padding:32px;color:#093a3f;font:16px/1.6 Arial,sans-serif">'.
            '<img src="https://www.myhausin.com/logo.png" alt="HausIn" width="192" height="57" style="display:block;width:192px;max-width:100%;height:auto;border:0">'.
            '<h1 style="font:italic 30px Georgia,serif;color:#00746f">'.$subject.'</h1>'.$body.
            '<p style="border-top:1px solid #dbe8e6;padding-top:18px;font-size:13px">HausIn · Playa del Carmen &amp; Tulum<br>'.
            '<a style="color:#00746f" href="mailto:'.self::ADDRESS.'">'.self::ADDRESS.'</a></p></div></body></html>';
        return ['subject'=>'HausIn | '.$subject,'html'=>$html,'to'=>self::ADDRESS,
            'reply'=>$data['email'], 'saveToSentItems'=>false];
    }

    private static function confirmation(array $data, string $subject): array
    {
        static $twig;
        $twig ??= new Environment(new FilesystemLoader(dirname(__DIR__, 2).'/templates/communications'), [
            'autoescape'=>'html', 'strict_variables'=>true,
        ]);
        $en = $data['language'] === 'en';
        // The recipient is unverified. Only fixed labels and allowlisted choices may reach the template.
        $proposal = $data['kind'] === 'proposal';
        $fields = [];
        if ($proposal) {
            $fields = array_filter([
                ($en ? 'Location' : 'Ubicación') => match ($data['location'] ?? '') {
                    'Playa del Carmen' => 'Playa del Carmen',
                    'Tulum' => 'Tulum',
                    'other' => $en ? 'Other' : 'Otra',
                    default => '',
                },
                ($en ? 'Bedrooms' : 'Recámaras') => match ($data['bedrooms'] ?? '') {
                    'studio' => $en ? 'Studio' : 'Estudio',
                    '1', '2', '3', '4', '5+' => $data['bedrooms'],
                    default => '',
                },
                ($en ? 'Status' : 'Estado') => match ($data['status'] ?? '') {
                    'operational' => $en ? 'Operational' : 'En operación',
                    'pending' => $en ? 'To be delivered' : 'Por entregar',
                    'other' => $en ? 'Other' : 'Otro',
                    default => '',
                },
            ]);
        }
        $icons = [];
        $names = ['email','whatsapp','instagram','facebook'];
        if ($fields) {
            $names[] = 'home';
        }
        foreach ($names as $name) {
            $png = file_get_contents(dirname(__DIR__, 2).'/assets/inquiry-mail/'.$name.'.png');
            if (!$png) {
                throw new \RuntimeException('Missing confirmation icon.');
            }
            $icons[$name.'@myhausin.com'] = $png;
        }
        return [
            'subject'=>$subject, 'to'=>$data['email'], 'reply'=>self::ADDRESS, 'icons'=>$icons,
            'html'=>$twig->render('confirmation.html.twig', [
                'en'=>$en, 'broker'=>$data['kind']==='broker', 'proposal'=>$proposal, 'fields'=>$fields,
                'address'=>self::ADDRESS, 'subject'=>$subject,
            ]),
        ];
    }

    public static function graph(HttpClientInterface $http, #[\SensitiveParameter] string $token, array $mail): void
    {
        $attachments = [];
        foreach ($mail['icons'] ?? [] as $cid=>$png) {
            $attachments[] = [
                '@odata.type'=>'#microsoft.graph.fileAttachment', 'contentType'=>'image/png',
                'name'=>strstr($cid, '@', true).'.png', 'contentId'=>$cid, 'isInline'=>true,
                'contentBytes'=>base64_encode($png),
            ];
        }
        $response = $http->request('POST',ContactGraph::MAILBOX.'/sendMail',[
            'auth_bearer'=>$token,'max_redirects'=>0,'json'=>['message'=>[
                ...($attachments ? ['attachments'=>$attachments] : []),
                'subject'=>$mail['subject'],'body'=>['contentType'=>'HTML','content'=>$mail['html']],
                'toRecipients'=>[['emailAddress'=>['address'=>$mail['to']]]],
                'replyTo'=>[['emailAddress'=>['address'=>$mail['reply']]]],
            ], 'saveToSentItems'=>$mail['saveToSentItems'] ?? true],
        ]);
        if ($response->getStatusCode() !== 202) {
            throw new \RuntimeException('Graph did not accept website email.', $response->getStatusCode());
        }
    }
}

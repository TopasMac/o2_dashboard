<?php
namespace App\Communications;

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
            $body = '';
            $labels = ['language'=>$t('Idioma','Language'),'name'=>$t('Nombre','Name'),'email'=>'Email',
                'phone'=>$t('Teléfono','Phone'),'location'=>$t('Ubicación','Location'),'building'=>$t('Edificio','Building'),
                'bedrooms'=>$t('Recámaras','Bedrooms'),'status'=>$t('Estado','Status'),'comments'=>$t('Comentarios','Comments')];
            $values = ['studio'=>$t('Estudio','Studio'),'operational'=>$t('En operación','Operational'),
                'pending'=>$t('Por entregar','To be delivered'),'other'=>$t('Otro','Other')];
            foreach ($labels as $key=>$label) {
                $value = $data[$key] ?? '';
                if ($value === '') {
                    continue;
                }
                if (in_array($key,['location','bedrooms','status'],true)) {
                    $value = $values[$value] ?? $value;
                }
                $body .= '<p><strong>'.$label.'</strong><br>'.($key==='phone'?'+':'').nl2br($escape($value)).'</p>';
            }
        } else {
            $subject = $proposal
                ? $t('Recibimos tu solicitud de propuesta','We received your proposal request')
                : $t('Recibimos tu mensaje','We received your message');
            $body = '<p>'.$t('Gracias por contactar a HausIn.','Thank you for contacting HausIn.').'</p><p>'.
                ($proposal
                    ? $t('Nuestro equipo revisará los detalles de tu propiedad y te contactará para preparar una propuesta personalizada.',
                        'Our team will review your property details and contact you about a personalized proposal.')
                    : $t('Nuestro equipo revisará tu mensaje y te responderá por correo electrónico.',
                        'Our team will review your message and reply by email.')).
                '</p><p>'.$t('Si quieres agregar algo, responde a este correo.','To add anything, just reply to this email.').'</p>';
        }
        $html = '<!doctype html><html lang="'.$data['language'].'"><body style="margin:0;background:#faf6ef;padding:24px">'.
            '<div style="max-width:540px;margin:auto;background:white;border-top:4px solid #00867f;padding:32px;color:#093a3f;font:16px/1.6 Arial,sans-serif">'.
            '<img src="https://www.myhausin.com/logo.png" alt="HausIn" width="192" height="57" style="display:block;width:192px;max-width:100%;height:auto;border:0">'.
            '<h1 style="font:italic 30px Georgia,serif;color:#00746f">'.$subject.'</h1>'.$body.
            '<p style="border-top:1px solid #dbe8e6;padding-top:18px;font-size:13px">HausIn · Playa del Carmen &amp; Tulum<br>'.
            '<a style="color:#00746f" href="mailto:'.self::ADDRESS.'">'.self::ADDRESS.'</a></p></div></body></html>';
        return ['subject'=>'HausIn | '.$subject,'html'=>$html,'to'=>$staff ? self::ADDRESS : $data['email'],
            'reply'=>$staff ? $data['email'] : self::ADDRESS];
    }

    public static function graph(HttpClientInterface $http, #[\SensitiveParameter] string $token, array $mail): void
    {
        $response = $http->request('POST',ContactGraph::MAILBOX.'/sendMail',[
            'auth_bearer'=>$token,'max_redirects'=>0,'json'=>['message'=>[
                'subject'=>$mail['subject'],'body'=>['contentType'=>'HTML','content'=>$mail['html']],
                'toRecipients'=>[['emailAddress'=>['address'=>$mail['to']]]],
                'replyTo'=>[['emailAddress'=>['address'=>$mail['reply']]]],
            ]],
        ]);
        if ($response->getStatusCode() !== 202) {
            throw new \RuntimeException('Graph did not accept website email.', $response->getStatusCode());
        }
    }
}

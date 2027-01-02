<?php

declare(strict_types=1);

namespace App\Tests\Service;

use App\Service\{NotificationClock, NotificationStore, SoftwareExpense};
use App\Tests\Support\NotificationDatabase;
use PHPUnit\Framework\TestCase;

final class SoftwareExpenseTest extends TestCase
{
    private const AWS = [
        'from' => 'invoicing@aws.com',
        'subject' => 'Amazon Web Services Billing Statement Available [Account: 123456789012]',
        'html' => '<p>Total in MXN:</p><strong>$1,868.79</strong> We will automatically charge the total amount due.'
            .'<a href="https://console.aws.amazon.com/billing/home#/bills?year=2026&amp;month=12">Bills</a>',
        'received_at' => '2027-01-01T19:22:01Z',
    ];

    public function testNormalPriorityAndIdempotentImport(): void
    {
        $clock = $this->createStub(NotificationClock::class);
        $clock->method('now')->willReturn(new \DateTimeImmutable('2027-01-02T00:00:00Z'));
        $db = NotificationDatabase::create();
        $store = new NotificationStore($db, $clock);
        $event = SoftwareExpense::parse(self::AWS);
        self::assertStringNotContainsString('123456789012', json_encode($event));
        self::assertSame('new', $store->previewSoftwareExpense($event, 1));
        self::assertSame('blocked', $store->previewSoftwareExpense($event, 3));
        self::assertSame(201, $store->import($event, 1)[0]);
        self::assertSame('duplicate', $store->import($event, 1)[1]['status']);
        self::assertSame('duplicate', $store->previewSoftwareExpense($event, 1));
        self::assertSame('blocked', $store->previewSoftwareExpense(['summary'=>'Different'] + $event, 1));
        $row = $db->fetchAssociative('SELECT * FROM notification');
        self::assertSame('normal', $row['priority']);
        self::assertSame('$1,868.79 MXN · Automatic payment', $row['message']);
        self::assertSame('AWS · December 2026', $row['title']);
        self::assertNull($row['action_url']);
        self::assertNull($row['action_label']);
        self::assertSame('December 2026', $event['billing_period']);
        self::assertSame($event['external_id'], SoftwareExpense::parse(['received_at'=>'2027-02-01T12:00:00Z'] + self::AWS)['external_id']);
    }

    public function testBillingPeriodRequiresValidAwsLink(): void
    {
        $mail = ['html'=>'<br>https://console.aws.amazon.com/billing/home#/bills?year=2026&amp;month=12<br>'] + self::AWS;
        self::assertSame('December 2026', SoftwareExpense::parse($mail)['billing_period']);
        foreach (['', 'https://example.org/billing/home#/bills?year=2026&month=12',
            'https://console.aws.amazon.com/billing/home#/bills?year=2026&month=13'] as $link) {
            $event = SoftwareExpense::parse(['html'=>'<a href="'.$link.'">Bills</a>'] + self::AWS);
            self::assertNull($event);
        }
    }

    public function testAwsIdentityFollowsAccountAndCanonicalPeriodAcrossDeliveryMonths(): void
    {
        $db = NotificationDatabase::create();
        $store = new NotificationStore($db, new NotificationClock());
        $december = SoftwareExpense::parse(self::AWS);
        $resend = SoftwareExpense::parse(['received_at'=>'2027-02-01T00:00:00Z'] + self::AWS);
        $janMail = ['received_at'=>'2027-02-02T00:00:00Z',
            'html'=>str_replace(['2026','month=12'],['2027','month=1'],self::AWS['html'])] + self::AWS;
        $january = SoftwareExpense::parse($janMail);
        $other = SoftwareExpense::parse(['subject'=>str_replace('123456789012','000000000001',self::AWS['subject'])] + self::AWS);
        $changed = SoftwareExpense::parse(['html'=>str_replace('1,868.79','2,001.00',self::AWS['html'])] + self::AWS);
        $usd = SoftwareExpense::parse(['html'=>str_replace('MXN','USD',self::AWS['html'])] + self::AWS);
        $decisions = [];
        foreach ([$december,$resend,$january,$other,$december,$changed,$usd] as $event) {
            $decisions[] = [$store->previewSoftwareExpense($event,1),$store->import($event,1)[1]['status']];
        }
        self::assertSame([
            ['new','created'],['duplicate','duplicate'],['new','created'],['new','created'],
            ['duplicate','duplicate'],['blocked','conflict'],['blocked','conflict'],
        ],$decisions);
        self::assertSame(3,(int)$db->fetchOne('SELECT COUNT(*) FROM notification'));
        self::assertSame('2027-01',$january['billing_month']);
        self::assertSame('January 2027',$january['billing_period']);
        self::assertSame($january,SoftwareExpense::parse(['html'=>str_replace('month=1','month=01',$janMail['html'])] + $janMail));
        self::assertSame('$1,868.79 USD · Automatic payment',$usd['summary']);
    }

    public function testAwsRequiresOneUnambiguousPeriod(): void
    {
        $base = 'https://console.aws.amazon.com/billing/home#/bills?';
        foreach (['year=2026','month=3','year=2026&month=00','year=2026&month=1&month=2',
            'year=2026&year=2027&month=3','year=2026&month=1.5','year=2026&month[]=1',
            'year=2026&month=12 '.$base.'year=2027&month=1'] as $query) {
            self::assertNull(SoftwareExpense::parse(['html'=>$base.$query] + self::AWS), $query);
        }
        self::assertSame(SoftwareExpense::parse(self::AWS),SoftwareExpense::parse([
            'html'=>self::AWS['html'].' '.$base.'month=12&year=2026',
        ] + self::AWS));
    }

    public function testLegacyReceiptKeyIsReadOnlyAndCannotCollideWithAnotherPeriod(): void
    {
        $db = NotificationDatabase::create();
        $store = new NotificationStore($db, new NotificationClock());
        $legacy = SoftwareExpense::parse(self::AWS);
        unset($legacy['billing_month']);
        $legacy['external_id'] = hash('sha256','AWS:123456789012:2027-01');
        self::assertSame(201,$store->import($legacy,1)[0]);
        $db->executeStatement("UPDATE notification_user_state SET archived_at='2027-01-02 12:00:00'");
        $snapshot = fn () => $db->fetchAllAssociative('SELECT * FROM notification JOIN notification_user_state ON notification.id = notification_id');
        $before = $snapshot();
        $resent = $store->softwareExpense(['received_at'=>'2027-02-01T12:00:00Z'] + self::AWS);
        self::assertSame('duplicate',$store->previewSoftwareExpense($resent,1));
        self::assertSame('duplicate',$store->import($resent,1)[1]['status']);
        $changed = $store->softwareExpense(['html'=>str_replace('MXN','USD',self::AWS['html'])] + self::AWS);
        self::assertSame('blocked',$store->previewSoftwareExpense($changed,1));
        self::assertSame(409,$store->import($changed,1)[0]);
        self::assertSame($before,$snapshot());
        $jan = $store->softwareExpense(['html'=>str_replace(['2026','month=12'],['2027','month=1'],self::AWS['html'])] + self::AWS);
        self::assertSame('new',$store->previewSoftwareExpense($jan,1));
        self::assertSame(201,$store->import($jan,1)[0]);

        $legacy['external_id'] = hash('sha256','AWS:123456789012:2027-02');
        $legacy['received_at'] = '2027-02-01T12:00:00+00:00';
        self::assertSame(201,$store->import($legacy,1)[0]);
        self::assertNull($store->softwareExpense(self::AWS), 'Two legacy matches need manual review.');
        $legacy['billing_period'] = null;
        $db->update('notification',['payload'=>json_encode($legacy)],['external_id'=>$legacy['external_id']]);
        self::assertNull($store->softwareExpense(self::AWS), 'An unidentified legacy bill needs manual review.');
        $other = $store->softwareExpense(['subject'=>str_replace('123456789012','000000000001',self::AWS['subject'])] + self::AWS);
        self::assertSame('new',$store->previewSoftwareExpense($other,1));
    }

    public function testInvalidProviderSettingsFailClosed(): void
    {
        foreach ([null, ['other'=>true], ['chatgpt'=>'false'], ['aws'=>1]] as $flags) {
            try {
                SoftwareExpense::enabledProviders(['software_providers'=>$flags]);
                self::fail('Invalid switches were accepted.');
            } catch (\InvalidArgumentException $e) {
                self::assertSame('Invalid software provider switches.', $e->getMessage());
            }
        }
    }

    public function testSoftwareFolderIsReadOnly(): void
    {
        $http = new \Symfony\Component\HttpClient\MockHttpClient(function ($method, $url) {
            self::assertSame('GET', $method);
            if (str_contains($url, '/software/messages?')) {
                self::assertStringContainsString('invoicing@aws.com', urldecode($url));
                self::assertStringNotContainsString('microsoft.com', parse_url(urldecode($url), PHP_URL_QUERY));
                self::assertStringNotContainsString('openai.com', urldecode($url));
            }
            $rows = match (true) {
                str_contains(urldecode($url), "displayName eq 'Accounting'") => [['id'=>'accounting']],
                str_contains(urldecode($url), "displayName eq 'Software'") => [['id'=>'software']],
                str_contains($url, '/software/messages?') => [
                    ['receivedDateTime'=>'2026-12-01T00:00:00Z'],
                    ['receivedDateTime'=>self::AWS['received_at'], 'subject'=>'Your Microsoft invoice ABC is ready',
                     'from'=>['emailAddress'=>['address'=>'microsoft-noreply@microsoft.com']]],
                    ['receivedDateTime'=>self::AWS['received_at'], 'subject'=>self::AWS['subject'],
                     'from'=>['emailAddress'=>['address'=>self::AWS['from']]],
                     'body'=>['contentType'=>'html', 'content'=>self::AWS['html']]],
                ],
            };
            return new \Symfony\Component\HttpClient\Response\MockResponse(json_encode(['value'=>$rows]));
        });
        $messages = iterator_to_array(\App\Communications\AdministrationGraph::software($http, 'synthetic'));
        self::assertCount(1, $messages);
        self::assertSame('AWS', SoftwareExpense::parse($messages[0])['provider']);
    }

    public function testOnlyRecognizedInvoices(): void
    {
        self::assertNull(SoftwareExpense::parse(['from'=>'other@example.com'] + self::AWS));
        self::assertNull(SoftwareExpense::parse(['subject'=>'Amplify Basic plan activated'] + self::AWS));
        $ms = SoftwareExpense::parse(['from'=>'microsoft-noreply@microsoft.com',
            'subject'=>'Your Microsoft invoice G123456789 is ready', 'html'=>'Amount: $15.75 USD'] + self::AWS);
        self::assertSame('$15.75 USD', $ms['summary']);
        $chat = ['from'=>'noreply@tm.openai.com', 'subject'=>'Your ChatGPT invoice for expensing',
            'hasAttachments'=>true, 'internetMessageId'=>'<invoice@example.com>', 'html'=>'Invoice attached'] + self::AWS;
        self::assertSame('Invoice attached in Outlook', SoftwareExpense::parse($chat)['summary']);
        self::assertNull(SoftwareExpense::parse(['hasAttachments'=>false] + $chat));
        self::assertSame('Statement available', SoftwareExpense::parse([
            'html'=>'No amount https://console.aws.amazon.com/billing/home#/bills?year=2026&month=12',
        ] + self::AWS)['summary']);
    }
}

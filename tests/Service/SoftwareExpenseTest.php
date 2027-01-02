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
        self::assertNotSame($event['external_id'], SoftwareExpense::parse(['received_at'=>'2027-02-01T12:00:00Z'] + self::AWS)['external_id']);
    }

    public function testBillingPeriodRequiresValidAwsLink(): void
    {
        $mail = ['html'=>'<br>https://console.aws.amazon.com/billing/home#/bills?year=2026&amp;month=12<br>'] + self::AWS;
        self::assertSame('December 2026', SoftwareExpense::parse($mail)['billing_period']);
        foreach (['', 'https://example.org/billing/home#/bills?year=2026&month=12',
            'https://console.aws.amazon.com/billing/home#/bills?year=2026&month=13'] as $link) {
            $event = SoftwareExpense::parse(['html'=>'<a href="'.$link.'">Bills</a>'] + self::AWS);
            self::assertNull($event['billing_period']);
        }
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
        self::assertSame('Statement available', SoftwareExpense::parse(['html'=>'No amount'] + self::AWS)['summary']);
    }
}

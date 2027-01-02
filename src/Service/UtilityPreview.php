<?php

declare(strict_types=1);

namespace App\Service;

/** One full scan. Only event identities and counters survive between messages. */
final class UtilityPreview
{
    private const EMPTY_COUNTS = [
        'emails'=>0, 'rejected'=>0, 'secondary'=>0,
        'new'=>0, 'duplicate'=>0, 'resolved'=>0, 'unknown'=>0, 'blocked'=>0,
        'mark_processed'=>0, 'mark_only'=>0, 'remain_unread'=>0, 'already_read'=>0,
    ];

    private array $providers;
    private array $planned = [];

    public function __construct(private readonly NotificationStore $store, private readonly int $recipient, private readonly bool $software = false)
    {
        $this->providers = array_fill_keys($software ? ['AWS','Microsoft','ChatGPT'] : ['cancun_gas','cfe','gignet','totalplay'], self::EMPTY_COUNTS);
    }

    /** Null means the parser rejected this email. An empty array means no notification is needed. */
    public function record(array $mail, ?array $events): void
    {
        $provider = $this->software ? SoftwareExpense::provider($mail['from']) : match (strtolower($mail['from'])) {
            Totalplay::SECOND_SENDER, Totalplay::SENDER => 'totalplay',
            Cfe::SENDER => 'cfe',
            GigNet::SENDER => 'gignet',
            default => 'cancun_gas',
        };
        $counts = &$this->providers[$provider];
        ++$counts['emails'];
        if (strtolower($mail['from']) === Totalplay::SECOND_SENDER) ++$counts['secondary'];
        if ($events === null) ++$counts['rejected'];
        $eligible = $events !== null;
        foreach ($events ?? [] as $event) {
            $key = $event['source'].':'.$event['notification_type'].':'.$event['external_id'];
            // A repeated event later in this scan would see the first import.
            $decision = $this->software ? $this->softwareDecision($event)
                : (isset($this->planned[$key]) ? 'duplicate' : $this->store->previewUtility($event, $this->recipient));
            ++$counts[$decision];
            if ($decision === 'blocked') {
                $eligible = false;
            } elseif (!$this->software) {
                $this->planned[$key] = true;
            }
            if (!$this->software && $event['unit_id'] === null) {
                ++$counts['unknown'];
                $eligible = false;
            }
        }
        $action = match (true) {
            $mail['isRead'] => 'already_read',
            !$eligible => 'remain_unread',
            !$events => 'mark_only',
            default => 'mark_processed',
        };
        ++$counts[$action];
    }

    public function softwareDecision(array $event): string
    {
        $key = $event['external_id'];
        $identity = SoftwareExpense::fingerprint($event);
        if (isset($this->planned[$key])) {
            return $this->planned[$key] === $identity ? 'duplicate' : 'blocked';
        }
        $decision = $this->store->previewSoftwareExpense($event, $this->recipient);
        if ($decision !== 'blocked') $this->planned[$key] = $identity;
        return $decision;
    }

    public function report(): array
    {
        $total = self::EMPTY_COUNTS;
        $providers = $this->providers;
        // A failed store operation stops apply before it drains any queued acknowledgements.
        $abort = array_sum(array_column($providers, 'blocked')) > 0;
        foreach ($providers as $provider=>$counts) {
            if ($abort) {
                $counts['remain_unread'] += $counts['mark_processed'] + $counts['mark_only'];
                $counts['mark_processed'] = $counts['mark_only'] = 0;
                $providers[$provider] = $counts;
            }
            foreach ($counts as $name=>$count) $total[$name] += $count;
        }
        return ['preview'=>true, 'providers'=>$providers, 'total'=>$total];
    }
}

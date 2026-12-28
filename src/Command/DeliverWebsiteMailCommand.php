<?php
namespace App\Command;

use App\Communications\{ContactGraph, InquiryMail, InquiryQueue};
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\HttpClient\HttpClient;
use Symfony\Component\HttpKernel\KernelInterface;
use Symfony\Component\Mailer\Transport;
use Symfony\Component\Mime\Email;
use Symfony\Component\Mime\Part\DataPart;

#[AsCommand(name:'app:website:deliver', description:'Deliver queued website notifications and confirmations')]
final class DeliverWebsiteMailCommand extends Command
{
    public function __construct(private InquiryQueue $queue, private KernelInterface $kernel)
    {
        parent::__construct();
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        try {
            if (in_array($this->kernel->getEnvironment(),['dev','test'],true)) {
                $smtp = Transport::fromDsn('smtp://127.0.0.1:1025');
                $failed = $this->queue->deliver(static function (array $mail) use ($smtp) {
                    $email = (new Email())->from(InquiryMail::ADDRESS)->to($mail['to'])->replyTo($mail['reply'])
                        ->subject($mail['subject'])->html($mail['html']);
                    foreach ($mail['icons'] ?? [] as $cid=>$png) {
                        $email->addPart((new DataPart($png, null, 'image/png'))->setContentId($cid)->asInline());
                    }
                    $smtp->send($email);
                });
            } elseif ($this->kernel->getEnvironment()==='prod' && !$this->kernel->isDebug()
                && getenv('HAUSIN_WEBSITE_SEND')==='1' && str_starts_with((string)getenv('HAUSIN_GRAPH_DIRECTORY'),'/')) {
                $http = HttpClient::create(['max_duration'=>25]);
                $token = null;
                $failed = $this->queue->deliver(static function (array $mail) use ($http,&$token) {
                    $token ??= ContactGraph::authenticate($http,getenv('HAUSIN_GRAPH_DIRECTORY'));
                    InquiryMail::graph($http,$token,$mail);
                });
            } else {
                $output->writeln('Website delivery disabled.');
                return Command::FAILURE;
            }
        } catch (\Throwable) {
            $output->writeln('Website queue unavailable.');
            return Command::FAILURE;
        }
        $output->writeln('Failed attempts: '.$failed);
        return $failed ? Command::FAILURE : Command::SUCCESS;
    }
}

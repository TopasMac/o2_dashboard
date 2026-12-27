<?php
namespace App\Controller\Api;

use App\Communications\WebsiteInquiries;
use Symfony\Component\HttpFoundation\{JsonResponse, Request};
use Symfony\Component\Routing\Attribute\Route;
use Symfony\Component\HttpKernel\Attribute\AsController;

#[AsController]
final class WebsiteInquiryController
{
    #[Route('/api/public/website/inquiries', methods:['POST'])]
    public function __invoke(Request $request, WebsiteInquiries $inquiries): JsonResponse
    {
        $response = static fn(int $status) => new JsonResponse(['received'=>$status<300],$status,['Cache-Control'=>'no-store']);
        if ($request->getContentTypeFormat() !== 'json') {
            return $response(415);
        }
        if (strlen($request->getContent()) > 32768) {
            return $response(413);
        }
        try {
            $data = $request->toArray();
        } catch (\Symfony\Component\HttpFoundation\Exception\JsonException) {
            return $response(400);
        }
        try {
            return $response($inquiries->save($data,$request->getClientIp() ?? 'unknown'));
        } catch (\Throwable) {
            return $response(503);
        }
    }
}

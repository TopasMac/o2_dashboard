<?php

namespace App\Serializer;

use ApiPlatform\State\SerializerContextBuilderInterface;
use App\Entity\Unit;
use Symfony\Component\DependencyInjection\Attribute\AsDecorator;
use Symfony\Component\DependencyInjection\Attribute\AutowireDecorated;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Security\Core\Authorization\AuthorizationCheckerInterface;

#[AsDecorator('api_platform.serializer.context_builder')]
final class UnitLookupContext implements SerializerContextBuilderInterface
{
    public function __construct(
        #[AutowireDecorated] private readonly SerializerContextBuilderInterface $inner,
        private readonly AuthorizationCheckerInterface $authorization,
    ) {
    }

    public function createFromRequest(Request $request, bool $normalization, ?array $extractedAttributes = null): array
    {
        $context = $this->inner->createFromRequest($request, $normalization, $extractedAttributes);
        if ($normalization && ($context['resource_class'] ?? null) === Unit::class
            && in_array('unit:lookup', $context['groups'] ?? [], true)
            && $this->authorization->isGranted('ROLE_MANAGER')) {
            $context['groups'][] = 'unit:transactions';
        }
        return $context;
    }
}

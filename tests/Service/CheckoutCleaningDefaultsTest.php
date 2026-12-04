<?php

namespace App\Tests\Service;

use App\Entity\{Employee, HKCleanings, Unit};
use App\Service\CheckoutCleaningDefaults;
use Doctrine\ORM\{EntityManagerInterface, EntityRepository};
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;

final class CheckoutCleaningDefaultsTest extends TestCase
{
    public static function defaults(): array
    {
        return [
            ['Playa del Carmen', 7, 'checkout', 'Rosario'],
            ['Playa del Carmen', 7, 'owner', 'Rosario'],
            ['Tulum', 51, 'checkout', 'Jovita'],
            ['Tulum', 9, 'owner', 'Jovita'],
        ];
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('defaults')]
    public function testNormalCheckoutAlwaysUsesTheRequestedCleaner(string $city, int $id, string $type, string $name): void
    {
        $unit = (new Unit())->setCity($city);
        (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, $id);
        $cleaning = (new HKCleanings())->setUnit($unit)->setCity($city)->setCleaningType($type);
        $expected = (new Employee())->setShortName($name)->setCity($city)->setArea('Cleaner');
        $repo = $this->createMock(EntityRepository::class);
        $repo->method('findBy')->with(['city' => $city, 'area' => 'Cleaner'])->willReturn([$expected]);
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('getRepository')->with(Employee::class)->willReturn($repo);
        self::assertSame($expected, (new CheckoutCleaningDefaults($em))->resolve($cleaning, new Employee()));
    }

    public function testPlayaUnit51IsAdminPerformedWithoutAnEmployeeRecord(): void
    {
        $unit = (new Unit())->setCity('Playa del Carmen');
        (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, 51);
        $em = $this->createMock(EntityManagerInterface::class);
        $em->expects(self::never())->method('getRepository');
        foreach (['checkout', 'Owner'] as $type) {
            $cleaning = (new HKCleanings())->setUnit($unit)->setCity('Playa del Carmen')->setCleaningType($type);
            self::assertNull((new CheckoutCleaningDefaults($em))->resolve($cleaning, new Employee()));
        }
    }

    public function testExtraCleaningKeepsItsExplicitEmployee(): void
    {
        $em = $this->createMock(EntityManagerInterface::class);
        $em->expects(self::never())->method('getRepository');
        $employee = new Employee();
        $cleaning = (new HKCleanings())->setCleaningType('Refresh');
        self::assertSame($employee, (new CheckoutCleaningDefaults($em))->resolve($cleaning, $employee));
    }

    public function testMissingOrAmbiguousDefaultFailsInsteadOfChoosingSomeoneElse(): void
    {
        $unit = (new Unit())->setCity('Playa del Carmen');
        (new \ReflectionProperty(Unit::class, 'id'))->setValue($unit, 7);
        $cleaning = (new HKCleanings())->setUnit($unit)->setCity('Playa del Carmen');
        $repo = $this->createMock(EntityRepository::class);
        $repo->method('findBy')->willReturn([]);
        $em = $this->createMock(EntityManagerInterface::class);
        $em->method('getRepository')->willReturn($repo);
        $this->expectException(BadRequestHttpException::class);
        $this->expectExceptionMessage('Rosario');
        (new CheckoutCleaningDefaults($em))->resolve($cleaning, new Employee());
    }
}

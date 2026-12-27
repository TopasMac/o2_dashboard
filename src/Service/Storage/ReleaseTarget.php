<?php

declare(strict_types=1);

namespace App\Service\Storage;

interface ReleaseTarget
{
    public function releaseObjects(string $database): PrivateObjects;
}

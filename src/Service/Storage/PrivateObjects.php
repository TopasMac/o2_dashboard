<?php

namespace App\Service\Storage;

interface PrivateObjects
{
    public function put(string $key, string $bytes): void;
    public function read(string $key, string $checksum): string;
    public function remove(string $key, string $checksum): void;
}

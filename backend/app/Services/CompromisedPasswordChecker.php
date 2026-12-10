<?php

namespace App\Services;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Http;

class CompromisedPasswordChecker
{
    /**
     * Check a password using HIBP's k-anonymity range API.
     *
     * @throws ConnectionException|RequestException
     */
    public function isCompromised(string $password): bool
    {
        $hash = strtoupper(sha1($password));
        $prefix = substr($hash, 0, 5);
        $suffix = substr($hash, 5);

        $response = Http::withHeaders(['Add-Padding' => 'true'])
            ->timeout(3)
            ->get("https://api.pwnedpasswords.com/range/{$prefix}")
            ->throw();

        foreach (preg_split('/\r\n|\r|\n/', $response->body()) as $line) {
            [$candidateSuffix] = array_pad(explode(':', $line, 2), 2, null);
            if (is_string($candidateSuffix) && hash_equals($suffix, strtoupper($candidateSuffix))) {
                return true;
            }
        }

        return false;
    }
}

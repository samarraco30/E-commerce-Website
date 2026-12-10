<?php

namespace App\Rules;

use App\Services\CompromisedPasswordChecker;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\RequestException;
use ZxcvbnPhp\Zxcvbn;

class StrongPassword implements ValidationRule
{
    public function __construct(
        private array $userInputs = [],
        private array $personalNames = []
    ) {}

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! is_string($value)) {
            return;
        }

        $valid = true;
        if (mb_strlen($value, 'UTF-8') < 8) {
            $fail('Password must contain at least 8 characters.');
            $valid = false;
        }

        if (! preg_match('/[A-Z]/', $value)) {
            $fail('Password must contain at least one uppercase letter.');
            $valid = false;
        }

        if (preg_match('/[^\p{L}\p{N}\s]/u', $value) !== 1) {
            $fail('Password must contain at least one special character.');
            $valid = false;
        }

        if ($this->containsPersonalName($value)) {
            $fail('Password must not contain personal information such as your name.');
            $valid = false;
        }

        if (! $valid) {
            return;
        }

        $strength = (new Zxcvbn)->passwordStrength($value, $this->userInputs);
        if ($strength['score'] < 3) {
            $fail('This password is too easy to guess. Choose a less predictable password.');
        }

        try {
            if (app(CompromisedPasswordChecker::class)->isCompromised($value)) {
                $fail('This password has appeared in known data breaches. Please choose another password.');
            }
        } catch (ConnectionException|RequestException) {
            $fail('Unable to check password safety right now. Please try again.');
        }
    }

    private function containsPersonalName(string $password): bool
    {
        $normalizedPassword = \Normalizer::normalize($password, \Normalizer::FORM_C);
        $normalizedPassword = $normalizedPassword === false ? $password : $normalizedPassword;

        foreach ($this->personalNames as $name) {
            if (! is_string($name) || mb_strlen($name, 'UTF-8') < 3) {
                continue;
            }

            $normalizedName = \Normalizer::normalize($name, \Normalizer::FORM_C);
            $normalizedName = $normalizedName === false ? $name : $normalizedName;

            if (mb_stripos($normalizedPassword, $normalizedName, 0, 'UTF-8') !== false) {
                return true;
            }
        }

        return false;
    }
}

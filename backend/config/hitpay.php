<?php

return [
    'api_key' => env('HITPAY_API_KEY'),
    'salt' => env('HITPAY_SALT'),
    'api_url' => rtrim(env('HITPAY_API_URL', 'https://api.sandbox.hit-pay.com'), '/'),
    'frontend_url' => rtrim(env('FRONTEND_URL', 'http://localhost:5173'), '/'),
    'timeout' => (int) env('HITPAY_TIMEOUT', 15),
];

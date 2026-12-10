<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PaymentAttempt;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PaymentController extends Controller
{
    public function show(Request $request, string $referenceNumber): JsonResponse
    {
        $attempt = PaymentAttempt::query()
            ->with('orders')
            ->where('reference_number', $referenceNumber)
            ->where('buyer_id', $request->user()->id)
            ->firstOrFail();

        return response()->json([
            'data' => [
                'referenceNumber' => $attempt->reference_number,
                'status' => $attempt->status,
                'amount' => (float) $attempt->amount,
                'currency' => $attempt->currency,
                'checkoutUrl' => $attempt->checkout_url,
                'orders' => $attempt->orders->map(fn ($order) => [
                    'id' => $order->order_number,
                    'status' => $order->status,
                ])->values(),
            ],
        ]);
    }
}

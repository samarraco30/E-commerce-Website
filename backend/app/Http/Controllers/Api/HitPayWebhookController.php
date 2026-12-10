<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\PaymentAttempt;
use App\Models\RefundTransaction;
use App\Services\HitPayGateway;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class HitPayWebhookController extends Controller
{
    public function __invoke(Request $request, HitPayGateway $gateway): JsonResponse
    {
        $rawBody = $request->getContent();
        if (! $gateway->verifyWebhook($rawBody, $request->header('Hitpay-Signature'))) {
            return response()->json(['message' => 'Invalid HitPay signature.'], 401);
        }

        $payload = json_decode($rawBody, true);
        if (! is_array($payload)) {
            return response()->json(['message' => 'Invalid HitPay event payload.'], 400);
        }

        $reference = $payload['reference_number'] ?? null;
        $providerId = $payload['payment_request_id'] ?? $payload['id'] ?? null;
        $status = strtolower((string) ($payload['status'] ?? ''));
        if (! is_string($reference) || ! is_string($providerId) || ! in_array($status, ['completed', 'paid', 'succeeded', 'failed'], true)) {
            return response()->json(['message' => 'Unsupported HitPay event.'], 400);
        }

        $attempt = PaymentAttempt::query()
            ->where('reference_number', $reference)
            ->where('provider_payment_request_id', $providerId)
            ->first();
        if (! $attempt) {
            Log::warning('HitPay event did not match a payment attempt.', [
                'reference_number' => $reference,
                'provider_payment_request_id' => $providerId,
            ]);

            return response()->json(['message' => 'Payment attempt not found.'], 404);
        }

        if (! is_numeric($payload['amount'] ?? null)
            || round((float) $payload['amount'], 2) !== round((float) $attempt->amount, 2)
            || strtoupper((string) ($payload['currency'] ?? '')) !== $attempt->currency) {
            Log::warning('HitPay event amount or currency did not match the payment attempt.', [
                'reference_number' => $reference,
            ]);

            return response()->json(['message' => 'Payment details do not match.'], 422);
        }

        DB::transaction(function () use ($attempt, $status): void {
            $lockedAttempt = PaymentAttempt::query()->lockForUpdate()->findOrFail($attempt->id);
            if ($lockedAttempt->status === 'paid') {
                return;
            }

            if (in_array($status, ['completed', 'paid', 'succeeded'], true)) {
                if ($lockedAttempt->status === 'cancelled') {
                    Log::critical('HitPay reported payment after the associated orders were cancelled.', [
                        'reference_number' => $lockedAttempt->reference_number,
                    ]);
                }
                $lockedAttempt->update(['status' => 'paid', 'paid_at' => now()]);
                $lockedAttempt->orders()->update(['payment_status' => 'paid']);
                foreach ($lockedAttempt->orders()->where('status', 'Cancelled')->get() as $cancelledOrder) {
                    $cancellationId = $cancelledOrder->cancellationRequests()
                        ->where('status', 'approved')
                        ->value('id');
                    RefundTransaction::query()->firstOrCreate(
                        ['idempotency_key' => 'late-payment-'.$lockedAttempt->id.'-'.$cancelledOrder->id],
                        [
                            'order_id' => $cancelledOrder->id,
                            'cancellation_id' => $cancellationId,
                            'payment_attempt_id' => $lockedAttempt->id,
                            'payment_method' => 'GCash',
                            'amount' => $cancelledOrder->subtotal + $cancelledOrder->shipping_fee - $cancelledOrder->discount_amount,
                            'status' => 'processing',
                            'failure_reason' => 'Payment completed after cancellation. A provider refund must be initiated and confirmed.',
                        ]
                    );
                }

                return;
            }

            if ($lockedAttempt->status === 'pending') {
                $lockedAttempt->update(['status' => 'failed']);
                $lockedAttempt->orders()->where('payment_status', 'pending')->update(['payment_status' => 'failed']);
            }
        });

        return response()->json(['message' => 'HitPay event received.']);
    }
}

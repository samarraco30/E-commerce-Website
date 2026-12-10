<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\OrderCancellation;
use App\Models\PaymentAttempt;
use App\Models\PlatformSetting;
use App\Models\RefundTransaction;
use App\Models\ReturnEvidence;
use App\Models\ReturnRequest;
use App\Models\SellerApplication;
use App\Services\OrderInventoryReservation;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;

class OrderResolutionController extends Controller
{
    private const CANCEL_REASONS = [
        'Changed my mind',
        'Ordered by mistake',
        'Found a better price',
        'Incorrect delivery address',
        'Delivery is taking too long',
        'Other',
    ];

    private const RETURN_REASONS = [
        'Wrong item received',
        'Damaged item received',
        'Defective product',
        'Missing items or accessories',
        'Product not as described',
        'Order not received',
        'Other',
    ];

    public function requestCancellation(
        Request $request,
        string $orderNumber,
        OrderInventoryReservation $inventory
    ): JsonResponse {
        $validated = $request->validate([
            'reason' => ['required', Rule::in(self::CANCEL_REASONS)],
            'description' => ['nullable', 'string', 'max:2000'],
        ]);

        $cancellation = DB::transaction(function () use ($request, $orderNumber, $validated, $inventory): OrderCancellation {
            $order = $request->user()->orders()->where('order_number', $orderNumber)->lockForUpdate()->firstOrFail();
            abort_unless(in_array($order->payment_method, ['Cash on delivery', 'GCash'], true), 422, 'Cancellations are available only for COD and GCash orders.');
            abort_unless(in_array($order->status, ['Order placed', 'Preparing', 'Ready to ship'], true), 409, 'This order can no longer be cancelled because it has been shipped or completed.');
            abort_if($order->cancellationRequests()->whereIn('status', ['pending', 'approved'])->exists(), 409, 'A cancellation request already exists for this order.');

            if ($order->payment_method === 'Cash on delivery') {
                abort_if($order->payment_status === 'paid', 409, 'A paid COD order must use the return and refund process.');
                $cancellation = $order->cancellationRequests()->create([
                    'buyer_id' => $request->user()->id,
                    'reason' => $validated['reason'],
                    'description' => isset($validated['description']) ? trim($validated['description']) : null,
                    'status' => 'approved',
                    'reviewed_at' => now(),
                ]);
                $this->cancelOrder($order, $inventory, $request->user()->id, 'buyer', 'Buyer cancellation automatically approved before courier pickup.');

                return $cancellation;
            }

            $attempt = PaymentAttempt::query()->lockForUpdate()->findOrFail($order->payment_attempt_id);
            abort_if($attempt->status === 'cancelled', 409, 'This payment request has already been cancelled.');
            $cancellation = $order->cancellationRequests()->create([
                'buyer_id' => $request->user()->id,
                'reason' => $validated['reason'],
                'description' => isset($validated['description']) ? trim($validated['description']) : null,
                'status' => 'pending',
            ]);

            return $cancellation;
        });

        return response()->json(['data' => $this->cancellationData($cancellation)], 201);
    }

    public function requestReturn(Request $request, string $orderNumber): JsonResponse
    {
        $validated = $request->validate([
            'reason' => ['required', Rule::in(self::RETURN_REASONS)],
            'description' => ['required', 'string', 'min:10', 'max:3000'],
            'refundType' => ['required', Rule::in(['full', 'partial'])],
            'requestedAmount' => ['nullable', 'numeric', 'gt:0'],
            'resolutionType' => ['required', Rule::in(['refund_only', 'return_and_refund'])],
            'refundDestination' => ['nullable', 'string', 'max:500'],
            'evidence' => ['nullable', 'array', 'max:5'],
            'evidence.*' => ['file', 'mimetypes:image/jpeg,image/png,image/webp,video/mp4,video/webm', 'max:20480'],
        ]);

        $order = $request->user()->orders()->where('order_number', $orderNumber)->firstOrFail();
        abort_unless(in_array($order->payment_method, ['Cash on delivery', 'GCash'], true), 422, 'Returns and refunds are available only for COD and GCash orders.');
        abort_unless($order->status === 'Delivered', 409, 'A return or refund request can only be opened after delivery.');
        abort_unless($order->payment_status === 'paid', 409, 'The order must be marked paid before requesting a refund.');
        abort_if($order->created_at->lt(now()->subDays((int) PlatformSetting::values()['return_window_days'])), 409, 'The return request window for this order has expired.');
        abort_if($order->returnRequest()->exists(), 409, 'A return or refund request already exists for this order.');

        $total = max(0, $order->subtotal + $order->shipping_fee - $order->discount_amount);
        $amount = $validated['refundType'] === 'full' ? $total : (float) ($validated['requestedAmount'] ?? 0);
        abort_if($amount <= 0 || $amount > $total, 422, 'The requested refund amount must be greater than zero and no more than the order total.');
        abort_if($order->payment_method === 'Cash on delivery' && blank($validated['refundDestination'] ?? null), 422, 'Provide a refund destination for admin review. COD refunds are processed manually.');

        $returnRequest = DB::transaction(function () use ($request, $order, $validated, $amount): ReturnRequest {
            $lockedOrder = Order::query()->lockForUpdate()->findOrFail($order->id);
            abort_if($lockedOrder->returnRequest()->exists(), 409, 'A return or refund request already exists for this order.');
            $return = $lockedOrder->returnRequest()->create([
                'buyer_id' => $request->user()->id,
                'reason' => $validated['reason'],
                'description' => trim($validated['description']),
                'refund_type' => $validated['refundType'],
                'requested_amount' => $amount,
                'resolution_type' => $validated['resolutionType'],
                'refund_destination' => $validated['refundDestination'] ?? null,
                'status' => 'pending',
                'refund_status' => 'refund_requested',
            ]);
            foreach ($request->file('evidence', []) as $file) {
                $return->evidence()->create([
                    'uploaded_by' => $request->user()->id,
                    'file_path' => $file->store('return-evidence', 'local'),
                    'mime_type' => $file->getMimeType() ?: 'application/octet-stream',
                    'file_size' => $file->getSize(),
                ]);
            }

            return $return;
        });

        return response()->json(['data' => $this->returnData($returnRequest->load('evidence'))], 201);
    }

    public function sellerRequests(Request $request): JsonResponse
    {
        $application = $this->approvedSeller($request);
        $cancellations = OrderCancellation::query()
            ->whereHas('order', fn ($query) => $query->where('seller_application_id', $application->id))
            ->with(['order', 'buyer'])
            ->latest()
            ->get()
            ->map(fn (OrderCancellation $item) => $this->cancellationData($item, true));
        $returns = ReturnRequest::query()
            ->whereHas('order', fn ($query) => $query->where('seller_application_id', $application->id))
            ->with(['order', 'buyer', 'evidence'])
            ->latest()
            ->get()
            ->map(fn (ReturnRequest $item) => $this->returnData($item, true));

        return response()->json(['data' => ['cancellations' => $cancellations, 'returns' => $returns]]);
    }

    public function sellerRespond(Request $request, string $type, int $id): JsonResponse
    {
        $application = $this->approvedSeller($request);
        $validated = $request->validate([
            'decision' => ['required', Rule::in(['accept', 'dispute'])],
            'explanation' => ['required', 'string', 'min:5', 'max:2000'],
        ]);
        abort_unless(in_array($type, ['cancellation', 'return'], true), 404);
        $model = $type === 'cancellation' ? OrderCancellation::class : ReturnRequest::class;

        $record = DB::transaction(function () use ($application, $request, $validated, $type, $id, $model) {
            $item = $model::query()
                ->whereKey($id)
                ->whereHas('order', fn ($query) => $query->where('seller_application_id', $application->id))
                ->lockForUpdate()
                ->firstOrFail();
            abort_unless($item->status === 'pending' || ($type === 'return' && $item->status === 'under_review'), 409, 'This request is no longer awaiting a seller response.');
            DB::table('seller_responses')->insert([
                'order_id' => $item->order_id,
                'seller_application_id' => $application->id,
                'user_id' => $request->user()->id,
                'request_type' => $type,
                'request_id' => $item->id,
                'decision' => $validated['decision'],
                'explanation' => trim($validated['explanation']),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $item->update([
                'seller_response' => trim($validated['explanation']),
                ...($type === 'return' ? [
                    'seller_responded_by' => $request->user()->id,
                    'seller_responded_at' => now(),
                    'status' => 'under_review',
                ] : []),
            ]);

            return $item;
        });

        return response()->json(['data' => ['id' => $record->id, 'status' => $record->status]]);
    }

    public function evidence(Request $request, ReturnEvidence $evidence)
    {
        $isAdmin = (bool) $request->user()?->is_admin;
        $application = $request->user()?->sellerApplication()->where('status', 'approved')->first();
        $belongsToSeller = $application && $evidence->returnRequest()->whereHas(
            'order',
            fn ($query) => $query->where('seller_application_id', $application->id)
        )->exists();
        abort_unless($isAdmin || $belongsToSeller, 403, 'You are not allowed to view this evidence.');
        abort_unless(Storage::disk('local')->exists($evidence->file_path), 404);

        return Storage::disk('local')->download($evidence->file_path);
    }

    public function cancellationsForAdmin(Request $request): JsonResponse
    {
        $this->ensureAdmin($request);
        $query = OrderCancellation::query();
        if ($status = $request->query('status')) {
            $query->where('status', $status);
        }

        return response()->json(['data' => $query
            ->with(['order.sellerApplication', 'buyer'])
            ->latest()
            ->paginate(25)
            ->through(fn (OrderCancellation $item) => $this->cancellationData($item, true))]);
    }

    public function updateCancellation(Request $request, OrderCancellation $cancellation, OrderInventoryReservation $inventory): JsonResponse
    {
        $this->ensureAdmin($request);
        $validated = $request->validate([
            'status' => ['required', Rule::in(['approved', 'rejected'])],
            'adminNote' => ['required', 'string', 'min:5', 'max:2000'],
        ]);

        DB::transaction(function () use ($request, $cancellation, $validated, $inventory): void {
            $item = OrderCancellation::query()->lockForUpdate()->findOrFail($cancellation->id);
            abort_unless($item->status === 'pending', 409, 'This cancellation request has already been decided.');
            $order = Order::query()->lockForUpdate()->findOrFail($item->order_id);
            $item->update([
                'status' => $validated['status'],
                'reviewed_by' => $request->user()->id,
                'reviewed_at' => now(),
                'admin_note' => trim($validated['adminNote']),
            ]);
            if ($validated['status'] !== 'approved') {
                return;
            }
            abort_unless(in_array($order->status, ['Order placed', 'Preparing', 'Ready to ship'], true), 409, 'The parcel has already been handed to the courier.');

            $attempt = null;
            if ($order->payment_method === 'GCash' && $order->payment_attempt_id) {
                $attempt = PaymentAttempt::query()->lockForUpdate()->findOrFail($order->payment_attempt_id);
            }
            if ($order->payment_method === 'GCash' && $order->payment_status === 'paid') {
                $refund = $this->createRefund($order, null, $item, $order->subtotal + $order->shipping_fee - $order->discount_amount, 'cancellation-'.$item->id, null);
                DB::table('admin_refund_actions')->insert([
                    'refund_transaction_id' => $refund->id,
                    'admin_id' => $request->user()->id,
                    'action' => 'approved',
                    'note' => trim($validated['adminNote']),
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            $ordersToCancel = collect([$order]);
            if ($attempt?->status === 'pending') {
                $attempt->update(['status' => 'cancelled']);
                $ordersToCancel = $attempt->orders()->lockForUpdate()->get();
            }
            foreach ($ordersToCancel as $orderToCancel) {
                if (in_array($orderToCancel->status, ['Order placed', 'Preparing', 'Ready to ship'], true)) {
                    $this->cancelOrder($orderToCancel, $inventory, $request->user()->id, 'admin', trim($validated['adminNote']));
                }
            }
        });

        return response()->json(['data' => ['id' => $cancellation->id, 'status' => $validated['status']]]);
    }

    private function cancelOrder(Order $order, OrderInventoryReservation $inventory, ?int $actorId, string $actorType, string $note): void
    {
        $previous = $order->status;
        $inventory->restore($order->items);
        $order->update([
            'status' => 'Cancelled',
            'tracking_history' => [
                ...($order->tracking_history ?? []),
                ['status' => 'Cancelled', 'at' => now()->toISOString(), 'note' => $note],
            ],
        ]);
        DB::table('order_status_history')->insert([
            'order_id' => $order->id,
            'from_status' => $previous,
            'to_status' => 'Cancelled',
            'changed_by' => $actorId,
            'actor_type' => $actorType,
            'note' => $note,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function createRefund(
        Order $order,
        ?ReturnRequest $return,
        ?OrderCancellation $cancellation,
        float $amount,
        string $idempotencyKey,
        ?string $destination
    ): RefundTransaction {
        return RefundTransaction::query()->firstOrCreate(
            ['idempotency_key' => $idempotencyKey],
            [
                'order_id' => $order->id,
                'return_request_id' => $return?->id,
                'cancellation_id' => $cancellation?->id,
                'payment_attempt_id' => $order->payment_attempt_id,
                'payment_method' => $order->payment_method,
                'amount' => number_format($amount, 2, '.', ''),
                'status' => 'approved',
                'destination' => $destination,
            ]
        );
    }

    private function approvedSeller(Request $request): SellerApplication
    {
        $application = $request->user()->sellerApplication()->where('status', 'approved')->first();
        abort_unless($application, 403, 'An approved seller account is required.');

        return $application;
    }

    private function ensureAdmin(Request $request): void
    {
        abort_unless($request->user()?->is_admin, 403, 'Administrator access is required.');
    }

    private function cancellationData(OrderCancellation $item, bool $includeOrder = false): array
    {
        $data = [
            'id' => $item->id,
            'reason' => $item->reason,
            'description' => $item->description,
            'status' => $item->status,
            'sellerResponse' => $item->seller_response,
            'adminNote' => $item->admin_note,
            'createdAt' => $item->created_at,
        ];
        if ($includeOrder && $item->relationLoaded('order') && $item->order) {
            $data['order'] = [
                'id' => $item->order->order_number,
                'status' => $item->order->status,
                'paymentMethod' => $item->order->payment_method,
                'paymentStatus' => $item->order->payment_status,
                'total' => $item->order->subtotal + $item->order->shipping_fee - $item->order->discount_amount,
                'seller' => $item->order->sellerApplication?->shop_name,
            ];
            $data['buyer'] = ['name' => $item->buyer?->name, 'email' => $item->buyer?->email];
        }

        return $data;
    }

    private function returnData(ReturnRequest $item, bool $includeOrder = false): array
    {
        $data = [
            'id' => $item->id,
            'reason' => $item->reason,
            'description' => $item->description,
            'refundType' => $item->refund_type,
            'requestedAmount' => (float) ($item->requested_amount ?? 0),
            'resolutionType' => $item->resolution_type,
            'refundStatus' => $item->refund_status,
            'status' => $item->status,
            'sellerResponse' => $item->seller_response,
            'createdAt' => $item->created_at,
            'evidence' => $item->relationLoaded('evidence')
                ? $item->evidence->map(fn (ReturnEvidence $file) => ['id' => $file->id, 'mimeType' => $file->mime_type])
                : [],
        ];
        if ($includeOrder && $item->relationLoaded('order') && $item->order) {
            $data['order'] = [
                'id' => $item->order->order_number,
                'status' => $item->order->status,
                'paymentMethod' => $item->order->payment_method,
                'paymentStatus' => $item->order->payment_status,
                'total' => $item->order->subtotal + $item->order->shipping_fee - $item->order->discount_amount,
                'items' => $item->order->items,
                'seller' => $item->order->sellerApplication?->shop_name,
            ];
            $data['buyer'] = ['name' => $item->buyer?->name, 'email' => $item->buyer?->email];
        }

        return $data;
    }
}

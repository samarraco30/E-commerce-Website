<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\OrderCancellation;
use App\Models\PlatformSetting;
use App\Models\RefundTransaction;
use App\Models\ReturnRequest;
use App\Models\SellerApplication;
use App\Models\SellerProductModerationLog;
use App\Models\SellerProduct;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

class AdminController extends Controller
{
    private const PRODUCT_MODERATION_REASONS = [
        'prohibited_item' => 'Prohibited or restricted item',
        'misleading_listing' => 'Misleading price or description',
        'suspected_counterfeit' => 'Suspected counterfeit or policy violation',
        'duplicate_or_test_listing' => 'Duplicate or test listing',
        'other' => 'Other policy concern',
    ];

    public function dashboard(Request $request): JsonResponse
    {
        $this->ensureAdmin($request);
        $range = $this->dashboardDateRange($request, true);
        $periodStart = $range['start'];
        $periodEnd = $range['end'];
        $users = User::query()->where('is_admin', false)->whereBetween('created_at', [$periodStart, $periodEnd]);
        $sellerApplications = SellerApplication::query()->whereBetween('created_at', [$periodStart, $periodEnd]);
        $products = SellerProduct::query()->whereBetween('created_at', [$periodStart, $periodEnd]);
        $orders = Order::query()->whereBetween('created_at', [$periodStart, $periodEnd]);
        $monthlyOrders = collect();
        $month = $periodStart->copy()->startOfMonth();
        while ($month->lte($periodEnd)) {
            $monthStart = $month->copy()->startOfMonth()->max($periodStart);
            $monthEnd = $month->copy()->endOfMonth()->min($periodEnd);
            $monthlyOrdersQuery = Order::query()
                ->whereBetween('created_at', [$monthStart, $monthEnd])
                ->whereNotIn('status', ['Cancelled', 'Refunded']);

            $monthlyOrders->push([
                'month' => $month->format('M Y'),
                'orders' => (clone $monthlyOrdersQuery)->count(),
                'revenue' => (float) $monthlyOrdersQuery->sum(DB::raw('subtotal + shipping_fee - discount_amount')),
            ]);
            $month->addMonth();
        }
        $categoryTotals = [];
        foreach (Order::query()
            ->whereBetween('created_at', [$periodStart, $periodEnd])
            ->select('items')
            ->cursor() as $order) {
            foreach ($order->items ?? [] as $item) {
                if (! is_array($item)) {
                    continue;
                }
                $category = trim((string) ($item['category'] ?? '')) ?: 'Other';
                $quantity = (int) ($item['quantity'] ?? 0);
                if ($quantity > 0) {
                    $categoryTotals[$category] = ($categoryTotals[$category] ?? 0) + $quantity;
                }
            }
        }
        arsort($categoryTotals);
        $categoryUnitTotal = array_sum($categoryTotals);
        $topCategories = [];
        foreach (array_slice($categoryTotals, 0, 5, true) as $category => $quantity) {
            $topCategories[] = ['category' => $category, 'quantity' => $quantity];
        }

        return response()->json(['data' => [
            'metrics' => [
                'users' => (clone $users)->count(),
                'verifiedUsers' => (clone $users)->where('is_verified', true)->count(),
                'suspendedUsers' => (clone $users)->where('is_suspended', true)->count(),
                'sellerApplications' => (clone $sellerApplications)->count(),
                'pendingSellerApplications' => (clone $sellerApplications)->where('status', 'pending')->count(),
                'products' => (clone $products)->count(),
                'activeProducts' => (clone $products)
                    ->where('is_active', true)
                    ->where('admin_suspended', false)
                    ->whereHas('sellerApplication', fn ($query) => $query
                        ->where('status', 'approved')
                        ->whereHas('user', fn ($userQuery) => $userQuery->where('is_suspended', false)))
                    ->count(),
                'suspendedProducts' => (clone $products)->where('admin_suspended', true)->count(),
                'orders' => (clone $orders)->count(),
                'pendingOrders' => (clone $orders)->whereIn('status', ['Order placed', 'Preparing', 'Ready to ship'])->count(),
                'completedOrders' => (clone $orders)->where('status', 'Delivered')->count(),
                'cancelledOrders' => (clone $orders)->where('status', 'Cancelled')->count(),
                'revenue' => (float) (clone $orders)->whereNotIn('status', ['Cancelled', 'Returned', 'Refunded'])
                    ->sum(DB::raw('subtotal + shipping_fee - discount_amount')),
                'pendingReturns' => ReturnRequest::query()->whereBetween('created_at', [$periodStart, $periodEnd])
                    ->whereIn('status', ['pending', 'under_review'])->count(),
                'reviews' => DB::table('product_reviews')
                    ->whereBetween('created_at', [$periodStart, $periodEnd])
                    ->count(),
            ],
            'period' => $range['period'],
            'dateRange' => [
                'from' => $periodStart->toDateString(),
                'to' => $periodEnd->toDateString(),
            ],
            'monthlyOrders' => $monthlyOrders,
            'topCategories' => $topCategories,
            'categoryUnitTotal' => $categoryUnitTotal,
            'settings' => PlatformSetting::values(),
        ]]);
    }

    private function dashboardDateRange(Request $request, bool $required = false): ?array
    {
        $validated = $request->validate([
            'period' => ['sometimes', 'string', Rule::in([
                'today',
                'yesterday',
                'this_week',
                'this_month',
                'last_month',
                'quarterly',
                'semi_annually',
                'annually',
                'custom',
            ])],
            'from' => ['required_if:period,custom', 'required_with:to', 'nullable', 'date_format:Y-m-d'],
            'to' => ['required_if:period,custom', 'required_with:from', 'nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);
        if (! $required && ! isset($validated['period']) && ! isset($validated['from'], $validated['to'])) {
            return null;
        }

        $period = $validated['period'] ?? ($required ? 'this_month' : 'custom');
        $now = now();
        $start = match ($period) {
            'today' => $now->copy()->startOfDay(),
            'yesterday' => $now->copy()->subDay()->startOfDay(),
            'this_week' => $now->copy()->startOfWeek(),
            'this_month' => $now->copy()->startOfMonth(),
            'last_month' => $now->copy()->startOfMonth()->subMonth(),
            'quarterly' => $now->copy()->startOfMonth()->subMonths(2),
            'semi_annually' => $now->copy()->startOfMonth()->subMonths(5),
            'annually' => $now->copy()->startOfMonth()->subMonths(11),
            'custom' => Carbon::createFromFormat('Y-m-d', $validated['from'])->startOfDay(),
        };
        $end = match ($period) {
            'today' => $now->copy()->endOfDay(),
            'yesterday' => $now->copy()->subDay()->endOfDay(),
            'this_week' => $now->copy()->endOfWeek(),
            'this_month' => $now->copy()->endOfDay(),
            'last_month' => $now->copy()->startOfMonth()->subSecond(),
            'quarterly', 'semi_annually', 'annually' => $now->copy()->endOfDay(),
            'custom' => Carbon::createFromFormat('Y-m-d', $validated['to'])->endOfDay(),
        };

        return compact('period', 'start', 'end');
    }

    public function accounts(Request $request): JsonResponse
    {
        $this->ensureAdmin($request);
        $isFlaggedFilter = $request->query('status') === 'flagged';
        $recentCancellations = collect();
        if ($isFlaggedFilter) {
            $recentCancellations = OrderCancellation::query()
                ->where('status', 'approved')
                ->where('updated_at', '>=', now()->subHours(48))
                ->select('buyer_id', DB::raw('COUNT(*) as cancellation_count'), DB::raw('MAX(updated_at) as latest_cancellation_at'))
                ->groupBy('buyer_id')
                ->get()
                ->keyBy('buyer_id');
        }
        $query = User::query()
            ->where('is_admin', false)
            ->with('sellerApplication:id,user_id,shop_name,status')
            ->withCount('orders');
        if ($search = trim((string) $request->query('search', ''))) {
            $userId = ctype_digit($search)
                ? (int) $search
                : (preg_match('/^USR-(\d+)$/i', $search, $matches) ? (int) $matches[1] : null);
            $query->where(fn ($builder) => $builder
                ->whereLike('name', "%{$search}%")
                ->orWhereLike('email', "%{$search}%")
                ->when($userId !== null, fn ($builder) => $builder->orWhere('id', $userId)));
        }
        if ($request->query('status') === 'suspended') {
            $query->where('is_suspended', true);
        } elseif ($request->query('status') === 'unverified') {
            $query->where('is_verified', false);
        } elseif ($request->query('status') === 'flagged') {
            $candidateFlags = $recentCancellations
                ->filter(fn ($stats) => (int) $stats->cancellation_count >= 3);
            $clearedFlags = $candidateFlags->isEmpty()
                ? collect()
                : User::query()
                    ->whereIn('id', $candidateFlags->keys())
                    ->whereNotNull('account_flag_cleared_at')
                    ->get(['id', 'account_flag_cleared_at'])
                    ->keyBy('id');
            $flaggedUserIds = $candidateFlags
                ->filter(function ($stats, $userId) use ($clearedFlags): bool {
                    $clearedAt = $clearedFlags->get($userId)?->account_flag_cleared_at;

                    return ! $clearedAt
                        || Carbon::parse($stats->latest_cancellation_at)->gt($clearedAt);
                })
                ->keys();
            $query->whereIn('id', $flaggedUserIds);
        }

        $approvedSeller = fn ($sellerQuery) => $sellerQuery->where('status', 'approved');
        $counts = null;
        if ($request->integer('page', 1) === 1) {
            $counts = [
                'all' => (clone $query)->count(),
                'buyers' => (clone $query)->whereDoesntHave('sellerApplication', $approvedSeller)->count(),
                'sellers' => (clone $query)->whereHas('sellerApplication', $approvedSeller)->count(),
            ];
        }
        if ($request->query('role') === 'sellers') {
            $query->whereHas('sellerApplication', $approvedSeller);
        } elseif ($request->query('role') === 'buyers') {
            $query->whereDoesntHave('sellerApplication', $approvedSeller);
        }

        $users = $query->latest()->paginate(10);
        if (! $isFlaggedFilter && $users->getCollection()->isNotEmpty()) {
            $recentCancellations = OrderCancellation::query()
                ->where('status', 'approved')
                ->where('updated_at', '>=', now()->subHours(48))
                ->whereIn('buyer_id', $users->getCollection()->pluck('id'))
                ->select('buyer_id', DB::raw('COUNT(*) as cancellation_count'), DB::raw('MAX(updated_at) as latest_cancellation_at'))
                ->groupBy('buyer_id')
                ->get()
                ->keyBy('buyer_id');
        }

        return response()->json([
            'data' => $users->through(function (User $user) use ($recentCancellations): array {
                $cancellationStats = $recentCancellations->get($user->id);
                $cancellationCount = (int) ($cancellationStats?->cancellation_count ?? 0);
                $latestCancellationAt = $cancellationStats?->latest_cancellation_at
                    ? Carbon::parse($cancellationStats->latest_cancellation_at)
                    : null;
                $flagged = $cancellationCount >= 3 && (
                    ! $user->account_flag_cleared_at
                    || ($latestCancellationAt && $latestCancellationAt->gt($user->account_flag_cleared_at))
                );

                return [
                    'id' => $user->id,
                    'name' => $user->name,
                    'email' => $user->email,
                    'phone' => $user->phone,
                    'createdAt' => $user->created_at,
                    'verified' => $user->is_verified,
                    'suspended' => $user->is_suspended,
                    'suspensionReason' => $user->suspension_reason,
                    'ordersCount' => $user->orders_count,
                    'recentCancellationsCount' => $cancellationCount,
                    'flagged' => $flagged,
                    'flagReason' => $flagged
                        ? "Multiple rapid order cancellations detected within 48 hours ({$cancellationCount})."
                        : null,
                    'sellerApplication' => $user->sellerApplication ? [
                        'shopName' => $user->sellerApplication->shop_name,
                        'status' => $user->sellerApplication->status,
                    ] : null,
                ];
            }),
            'counts' => $counts,
        ]);
    }

    public function clearAccountFlag(Request $request, User $user): JsonResponse
    {
        $this->ensureAdmin($request);
        abort_if($user->is_admin || $request->user()->is($user), 403, 'Administrator accounts cannot be changed here.');

        $user->forceFill(['account_flag_cleared_at' => now()])->save();

        return response()->json(['data' => [
            'id' => $user->id,
            'flagged' => false,
            'flagReason' => null,
            'suspended' => $user->is_suspended,
        ]]);
    }

    public function updateAccount(Request $request, User $user): JsonResponse
    {
        $this->ensureAdmin($request);
        abort_if($user->is_admin || $request->user()->is($user), 403, 'Administrator accounts cannot be changed here.');
        $validated = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:255'],
            'email' => ['sometimes', 'required', 'email', 'max:255', Rule::unique('users', 'email')->ignore($user->id)],
            'phone' => ['sometimes', 'nullable', 'string', 'max:40'],
            'verified' => ['sometimes', 'required', 'boolean'],
            'suspended' => ['sometimes', 'required', 'boolean'],
            'suspensionReason' => ['nullable', 'string', 'max:500'],
        ]);
        if (
            ($validated['suspended'] ?? false)
            && ! $user->is_suspended
            && trim((string) ($validated['suspensionReason'] ?? '')) === ''
        ) {
            throw ValidationException::withMessages([
                'suspensionReason' => 'Enter a reason before suspending this account.',
            ]);
        }
        $updates = collect($validated)->only(['name', 'email', 'phone'])->all();
        if (isset($validated['email']) && $validated['email'] !== $user->email) {
            $updates['email_verified_at'] = null;
        }
        if (array_key_exists('verified', $validated)) {
            $updates['is_verified'] = $validated['verified'];
        }
        if (array_key_exists('suspended', $validated)) {
            $updates['is_suspended'] = $validated['suspended'];
            $updates['suspension_reason'] = $validated['suspended']
                ? trim((string) ($validated['suspensionReason'] ?? $user->suspension_reason))
                : null;
        }
        $user->forceFill($updates)->save();
        if ($user->is_suspended) {
            $user->tokens()->delete();
        }

        return response()->json(['data' => [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'phone' => $user->phone,
            'verified' => $user->is_verified,
            'suspended' => $user->is_suspended,
            'suspensionReason' => $user->suspension_reason,
        ]]);
    }

    public function deleteAccount(Request $request, User $user): JsonResponse
    {
        $this->ensureAdmin($request);
        abort_if($user->is_admin || $request->user()->is($user), 403, 'Administrator accounts cannot be deleted here.');

        DB::transaction(function () use ($user): void {
            $user->tokens()->delete();
            $user->forceFill(['remember_token' => null])->save();
            DB::table('password_reset_tokens')->where('email', $user->email)->delete();
            DB::table('sessions')->where('user_id', $user->id)->delete();
            $user->delete();
        });

        return response()->json(['data' => [
            'id' => $user->id,
            'deletedAt' => $user->deleted_at,
        ]]);
    }

    public function products(Request $request): JsonResponse
    {
        $this->ensureAdmin($request);
        $validated = $request->validate([
            'search' => ['sometimes', 'string', 'max:255'],
            'status' => ['sometimes', 'string', Rule::in([
                'active',
                'restricted',
                'out_of_stock',
                'draft',
                'suspended',
                'inactive',
            ])],
            'category' => ['sometimes', 'nullable', 'string', 'max:120'],
        ]);
        $query = SellerProduct::query()->with([
            'sellerApplication:id,user_id,shop_name,status,application_data',
            'sellerApplication.user:id,is_verified,is_suspended',
        ]);
        if ($search = trim($validated['search'] ?? '')) {
            $query->where(fn ($builder) => $builder
                ->whereLike('name', "%{$search}%")
                ->orWhereLike('category', "%{$search}%")
                ->orWhereLike('sku', "%{$search}%")
                ->orWhereHas('sellerApplication', fn ($sellerQuery) => $sellerQuery
                    ->whereLike('shop_name', "%{$search}%")));
        }
        if (! empty($validated['category'])) {
            $query->where('category', $validated['category']);
        }
        $status = $validated['status'] ?? '';
        if (in_array($status, ['restricted', 'suspended'], true)) {
            $query->where('admin_suspended', true);
        } elseif (in_array($status, ['draft', 'inactive'], true)) {
            $query->where('is_active', false)->where('admin_suspended', false);
        } elseif ($status === 'out_of_stock') {
            $query->where('is_active', true)->where('stock', '<=', 0)->where('admin_suspended', false);
        } elseif ($status === 'active') {
            $query->where('is_active', true)->where('stock', '>', 0)->where('admin_suspended', false);
        }

        $categories = $request->integer('page', 1) === 1
            ? SellerProduct::query()->distinct()->orderBy('category')->pluck('category')
            : null;

        return response()->json([
            'data' => $query->latest()->paginate(10)->through(function (SellerProduct $product): array {
                $sellerApplication = $product->sellerApplication;
                $sellerDetails = $sellerApplication->application_data ?? [];
                $location = collect([
                    $sellerDetails['businessBarangay'] ?? null,
                    $sellerDetails['businessCity'] ?? $sellerDetails['pickupCity'] ?? null,
                    $sellerDetails['businessProvince'] ?? $sellerDetails['pickupProvince'] ?? null,
                ])->filter(fn ($value) => is_string($value) && trim($value) !== '')->implode(', ');

                return [
                    'id' => $product->id,
                    'name' => $product->name,
                    'description' => $product->description,
                    'category' => $product->category,
                    'sku' => $product->sku,
                    'price' => $product->price,
                    'unit' => $product->unit,
                    'stock' => $product->stock,
                    'criticalStockLevel' => $product->critical_stock_level,
                    'isActive' => $product->is_active,
                    'adminSuspended' => $product->admin_suspended,
                    'moderationReason' => $product->admin_moderation_reason,
                    'imageUrl' => $product->product_media
                        ? url("/api/marketplace/products/{$product->id}/media/0")
                        : ($product->image_url ?: '/images/handwoven-basket.svg'),
                    'sellerApplicationId' => $sellerApplication->id,
                    'shopName' => $sellerApplication->shop_name,
                    'sellerStatus' => $sellerApplication->status,
                    'sellerVerified' => (bool) ($sellerApplication->user?->is_verified ?? false),
                    'sellerSuspended' => (bool) ($sellerApplication->user?->is_suspended ?? false),
                    'sellerLocation' => $location,
                    'createdAt' => $product->created_at,
                ];
            }),
            'categories' => $categories,
        ]);
    }

    public function productModerationHistory(Request $request, SellerProduct $product): JsonResponse
    {
        $this->ensureAdmin($request);

        return response()->json([
            'data' => $product->moderationLogs()
                ->with('admin:id,name')
                ->get()
                ->map(fn (SellerProductModerationLog $log): array => [
                    'action' => $log->action,
                    'reasonCategory' => $log->reason_category,
                    'note' => $log->note,
                    'adminName' => $log->admin?->name ?? 'Former administrator',
                    'createdAt' => $log->created_at,
                ])
                ->values(),
        ]);
    }

    public function moderateProduct(Request $request, SellerProduct $product): JsonResponse
    {
        $this->ensureAdmin($request);
        $validated = $request->validate([
            'suspended' => ['required', 'boolean'],
            'reasonCategory' => [
                'nullable',
                'required_if:suspended,true',
                Rule::in(array_keys(self::PRODUCT_MODERATION_REASONS)),
            ],
            'note' => ['nullable', 'string', 'max:400'],
        ]);
        if ($product->admin_suspended === $validated['suspended']) {
            return response()->json(['data' => [
                'id' => $product->id,
                'suspended' => $product->admin_suspended,
                'reason' => $product->admin_moderation_reason,
            ]]);
        }

        $product->loadMissing('sellerApplication');
        DB::transaction(function () use ($product, $validated, $request): void {
            $reasonCategory = $validated['suspended'] ? $validated['reasonCategory'] : null;
            $note = $validated['suspended'] ? trim((string) ($validated['note'] ?? '')) : null;
            $reason = $reasonCategory
                ? self::PRODUCT_MODERATION_REASONS[$reasonCategory].($note !== '' ? ": {$note}" : '')
                : null;

            $product->update([
                'admin_suspended' => $validated['suspended'],
                'admin_moderation_reason' => $reason,
            ]);

            SellerProductModerationLog::create([
                'seller_product_id' => $product->id,
                'product_name' => $product->name,
                'sku' => $product->sku,
                'seller_shop_name' => $product->sellerApplication->shop_name,
                'admin_id' => $request->user()->id,
                'action' => $validated['suspended'] ? 'restricted' : 'reinstated',
                'reason_category' => $reasonCategory,
                'note' => $note,
            ]);
        });

        return response()->json(['data' => [
            'id' => $product->id,
            'suspended' => $product->admin_suspended,
            'reason' => $product->admin_moderation_reason,
        ]]);
    }

    public function transactions(Request $request): JsonResponse
    {
        $this->ensureAdmin($request);
        $range = $this->dashboardDateRange($request);
        $query = Order::query()->with([
            'buyer:id,name,email,is_suspended',
            'sellerApplication:id,shop_name,user_id',
            'returnRequest:id,order_id,status',
        ]);
        if ($range) {
            $query->whereBetween('created_at', [$range['start'], $range['end']]);
        }
        if ($status = $request->query('status')) {
            $query->where('status', $status);
        }
        if ($search = trim((string) $request->query('search', ''))) {
            $query->where(fn ($builder) => $builder
                ->whereLike('order_number', "%{$search}%")
                ->orWhereHas('buyer', fn ($userQuery) => $userQuery
                    ->whereLike('name', "%{$search}%")
                    ->orWhereLike('email', "%{$search}%"))
                ->orWhereHas('sellerApplication', fn ($sellerQuery) => $sellerQuery
                    ->whereLike('shop_name', "%{$search}%")));
        }
        $orders = $query->latest()->paginate(10);
        $settings = PlatformSetting::values();
        $pageBuyerIds = $orders->getCollection()->pluck('buyer_id')->unique();
        $recentCounts = Order::query()
            ->whereIn('buyer_id', $pageBuyerIds)
            ->where('created_at', '>=', now()->subHour())
            ->select('buyer_id', DB::raw('COUNT(*) as order_count'))
            ->groupBy('buyer_id')
            ->pluck('order_count', 'buyer_id');

        return response()->json(['data' => $orders->through(function (Order $order) use ($settings, $recentCounts): array {
            $gross = max(0, $order->subtotal + $order->shipping_fee - $order->discount_amount);
            $reasons = [];
            if ($gross >= (float) $settings['suspicious_order_amount']) {
                $reasons[] = 'Order total exceeds the review threshold.';
            }
            if (($recentCounts[$order->buyer_id] ?? 0) >= 5) {
                $reasons[] = 'Buyer placed five or more orders in the last hour.';
            }

            return [
                'id' => $order->order_number,
                'placedAt' => $order->created_at,
                'buyer' => ['name' => $order->buyer->name, 'email' => $order->buyer->email, 'suspended' => $order->buyer->is_suspended],
                'shopName' => $order->sellerApplication->shop_name,
                'items' => $order->items,
                'subtotal' => $order->subtotal,
                'shippingFee' => $order->shipping_fee,
                'discountAmount' => $order->discount_amount,
                'total' => $gross,
                'status' => $order->status,
                'paymentMethod' => $order->payment_method,
                'trackingNumber' => $order->tracking_number,
                'returnStatus' => $order->returnRequest?->status,
                'suspicious' => $reasons !== [],
                'suspiciousReasons' => $reasons,
            ];
        })]);
    }

    public function returnRequests(Request $request): JsonResponse
    {
        $this->ensureAdmin($request);
        $query = ReturnRequest::query()->with([
            'buyer:id,name,email',
            'order:id,order_number,status,subtotal,shipping_fee,discount_amount,items,seller_application_id,payment_method,payment_status',
            'order.sellerApplication:id,shop_name',
            'reviewer:id,name',
            'evidence',
        ]);
        if ($status = $request->query('status')) {
            $query->where('status', $status);
        }

        return response()->json(['data' => $query->latest()->paginate(10)->through(fn (ReturnRequest $return): array => [
            'id' => $return->id,
            'reason' => $return->reason,
            'description' => $return->description,
            'status' => $return->status,
            'refundType' => $return->refund_type,
            'requestedAmount' => (float) ($return->requested_amount ?? 0),
            'resolutionType' => $return->resolution_type,
            'refundStatus' => $return->refund_status,
            'sellerResponse' => $return->seller_response,
            'evidence' => $return->evidence->map(fn ($file) => [
                'id' => $file->id,
                'mimeType' => $file->mime_type,
            ]),
            'adminNote' => $return->admin_note,
            'createdAt' => $return->created_at,
            'reviewer' => $return->reviewer?->name,
            'buyer' => ['id' => $return->buyer->id, 'name' => $return->buyer->name, 'email' => $return->buyer->email],
            'order' => [
                'id' => $return->order->order_number,
                'status' => $return->order->status,
                'paymentMethod' => $return->order->payment_method,
                'paymentStatus' => $return->order->payment_status,
                'total' => $return->order->subtotal + $return->order->shipping_fee - $return->order->discount_amount,
                'items' => $return->order->items,
                'shopName' => $return->order->sellerApplication->shop_name,
            ],
        ])]);
    }

    public function updateReturnRequest(Request $request, ReturnRequest $returnRequest): JsonResponse
    {
        $this->ensureAdmin($request);
        $validated = $request->validate([
            'status' => ['required', Rule::in(['under_review', 'approved', 'rejected', 'resolved'])],
            'adminNote' => ['nullable', 'string', 'max:2000'],
        ]);
        DB::transaction(function () use ($request, $returnRequest, $validated): void {
            $lockedRequest = ReturnRequest::query()->lockForUpdate()->findOrFail($returnRequest->id);
            $allowedStatuses = match ($lockedRequest->status) {
                'pending' => ['under_review', 'approved', 'rejected'],
                'under_review' => ['approved', 'rejected'],
                default => [],
            };
            abort_unless(in_array($validated['status'], $allowedStatuses, true), 409, 'This return request cannot move to that status.');
            $lockedRequest->update([
                'status' => $validated['status'],
                'admin_note' => $validated['adminNote'] ?? null,
                'reviewed_by' => $request->user()->id,
                'reviewed_at' => now(),
                'refund_status' => $validated['status'] === 'rejected' ? 'rejected' : $lockedRequest->refund_status,
            ]);

            $refundTransaction = null;
            if ($validated['status'] === 'approved') {
                $order = $lockedRequest->order()->lockForUpdate()->firstOrFail();
                abort_unless(in_array($order->payment_method, ['Cash on delivery', 'GCash'], true), 422, 'Refunds are supported only for COD and GCash orders.');
                abort_unless($order->payment_status === 'paid', 409, 'A refund requires confirmed payment.');
                $refundTransaction = RefundTransaction::query()->firstOrCreate(
                    ['idempotency_key' => 'return-'.$lockedRequest->id],
                    [
                        'order_id' => $order->id,
                        'return_request_id' => $lockedRequest->id,
                        'payment_attempt_id' => $order->payment_attempt_id,
                        'payment_method' => $order->payment_method,
                        'amount' => $lockedRequest->requested_amount,
                        'status' => 'approved',
                        'destination' => $order->payment_method === 'Cash on delivery' ? $lockedRequest->refund_destination : null,
                    ]
                );
                $lockedRequest->update([
                    'refund_status' => $refundTransaction->status,
                    'status' => 'approved',
                ]);
            } elseif ($validated['status'] === 'rejected') {
                $lockedRequest->update(['refund_status' => 'rejected']);
            }

            DB::table('admin_refund_actions')->insert([
                'refund_transaction_id' => $refundTransaction?->id
                    ?? RefundTransaction::query()->where('return_request_id', $lockedRequest->id)->value('id'),
                'admin_id' => $request->user()->id,
                'action' => $validated['status'],
                'note' => trim($validated['adminNote'] ?? 'No additional note provided.'),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        });

        return response()->json(['data' => ['id' => $returnRequest->id, 'status' => $returnRequest->status]]);
    }

    public function refundTransactions(Request $request): JsonResponse
    {
        $this->ensureAdmin($request);
        $query = RefundTransaction::query();
        if ($status = $request->query('status')) {
            $query->where('status', $status);
        }

        return response()->json(['data' => $query
            ->with(['order.buyer:id,name,email', 'returnRequest', 'paymentAttempt:id,reference_number', 'actions.admin:id,name'])
            ->latest()
            ->paginate(10)
            ->through(fn (RefundTransaction $refund): array => [
                'id' => $refund->id,
                'orderId' => $refund->order->order_number,
                'buyer' => $refund->order->buyer?->name,
                'paymentMethod' => $refund->payment_method,
                'amount' => (float) $refund->amount,
                'status' => $refund->status,
                'destination' => $refund->destination,
                'providerReference' => $refund->provider_reference,
                'failureReason' => $refund->failure_reason,
                'createdAt' => $refund->created_at,
                'returnRequestId' => $refund->return_request_id,
                'originalPaymentReference' => $refund->paymentAttempt?->reference_number,
                'history' => $refund->actions->map(fn ($action) => [
                    'action' => $action->action,
                    'note' => $action->note,
                    'referenceNumber' => $action->reference_number,
                    'admin' => $action->admin?->name,
                    'createdAt' => $action->created_at,
                ]),
            ])]);
    }

    public function updateRefundTransaction(Request $request, RefundTransaction $refund): JsonResponse
    {
        $this->ensureAdmin($request);
        $validated = $request->validate([
            'status' => ['required', Rule::in(['processing', 'refunded', 'failed'])],
            'referenceNumber' => ['nullable', 'string', 'max:120', Rule::unique('refund_transactions', 'provider_reference')->ignore($refund->id)],
            'note' => ['required', 'string', 'min:5', 'max:2000'],
            'verified' => ['sometimes', 'boolean'],
        ]);
        abort_if($refund->status === 'refunded', 409, 'This refund is already confirmed and cannot be changed.');
        if ($refund->payment_method === 'GCash') {
            abort_unless(
                $validated['status'] !== 'processing' || filled($validated['referenceNumber'] ?? $refund->provider_reference),
                422,
                'Enter the HitPay refund reference after initiating the refund.'
            );
            abort_if(
                $validated['status'] === 'refunded',
                409,
                'A GCash refund can only be marked refunded after confirmation from HitPay. The current HitPay integration does not expose a documented refund-confirmation endpoint.'
            );
            abort_unless($validated['status'] === 'failed' || $refund->status !== 'failed', 409, 'A failed refund cannot be restarted without provider confirmation.');
        }
        if ($validated['status'] === 'refunded') {
            abort_unless($refund->payment_method === 'Cash on delivery', 422, 'Manual refund confirmation is only available for paid COD orders.');
            abort_unless(($validated['verified'] ?? false) && filled($validated['referenceNumber'] ?? null), 422, 'Confirm the manual payment and enter its reference before marking this COD refund complete.');
        }
        abort_if($validated['status'] === 'processing' && $refund->status === 'failed', 409, 'A failed refund cannot be restarted without a new approved request.');

        DB::transaction(function () use ($request, $refund, $validated): void {
            $lockedRefund = RefundTransaction::query()->lockForUpdate()->findOrFail($refund->id);
            $lockedRefund->update([
                'status' => $validated['status'],
                'provider_reference' => $validated['referenceNumber'] ?? $lockedRefund->provider_reference,
                'failure_reason' => $validated['status'] === 'failed' ? trim($validated['note']) : null,
                'processed_by' => $request->user()->id,
                'confirmed_at' => $validated['status'] === 'refunded' ? now() : null,
            ]);
            if ($lockedRefund->return_request_id) {
                $lockedRefund->returnRequest()->update(['refund_status' => $validated['status']]);
            }
            DB::table('admin_refund_actions')->insert([
                'refund_transaction_id' => $lockedRefund->id,
                'admin_id' => $request->user()->id,
                'action' => $validated['status'],
                'note' => trim($validated['note']),
                'reference_number' => $validated['referenceNumber'] ?? null,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        });

        return response()->json(['data' => ['id' => $refund->id, 'status' => $validated['status']]]);
    }

    public function settings(Request $request): JsonResponse
    {
        $this->ensureAdmin($request);

        return response()->json(['data' => PlatformSetting::values()]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $this->ensureAdmin($request);
        $validated = $request->validate([
            'default_shipping_fee' => ['required', 'numeric', 'min:0', 'max:99999'],
            'buyer_verification_required' => ['required', 'boolean'],
            'returns_enabled' => ['required', 'boolean'],
            'return_window_days' => ['required', 'integer', 'min:1', 'max:365'],
            'suspicious_order_amount' => ['required', 'numeric', 'gt:0', 'max:999999999'],
            'support_email' => ['nullable', 'email', 'max:255'],
        ]);
        $setting = PlatformSetting::query()->first();
        if ($setting) {
            $setting->update(['settings' => $validated]);
        } else {
            $setting = PlatformSetting::query()->create(['settings' => $validated]);
        }

        return response()->json(['data' => $setting->settings]);
    }

    public function transactionsReport(Request $request): StreamedResponse
    {
        $this->ensureAdmin($request);
        $filename = 'marketplace-transactions-'.now()->format('Y-m-d').'.csv';
        $orders = Order::query()->with(['buyer:id,name,email', 'sellerApplication:id,shop_name'])->orderBy('id');

        return response()->streamDownload(function () use ($orders): void {
            $stream = fopen('php://output', 'w');
            fputcsv($stream, ['Order', 'Date', 'Buyer', 'Buyer email', 'Shop', 'Status', 'Subtotal', 'Shipping', 'Discount', 'Total']);
            $orders->chunk(500, function ($batch) use ($stream): void {
                foreach ($batch as $order) {
                    fputcsv($stream, [
                        $order->order_number,
                        $order->created_at?->toISOString(),
                        $order->buyer->name,
                        $order->buyer->email,
                        $order->sellerApplication->shop_name,
                        $order->status,
                        $order->subtotal,
                        $order->shipping_fee,
                        $order->discount_amount,
                        $order->subtotal + $order->shipping_fee - $order->discount_amount,
                    ]);
                }
            });
            fclose($stream);
        }, $filename, ['Content-Type' => 'text/csv']);
    }

    private function ensureAdmin(Request $request): void
    {
        abort_unless($request->user()->is_admin, 403, 'Administrator access is required.');
    }
}

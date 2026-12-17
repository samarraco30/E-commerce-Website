<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\PaymentAttempt;
use App\Models\RefundTransaction;
use App\Models\SellerApplication;
use App\Models\SellerProduct;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class OrderTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $now = now();
        DB::table('regions')->insert([
            'code' => '0300000000',
            'name' => 'Region 3',
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        DB::table('provinces')->insert([
            'code' => '0308000000',
            'region_code' => '0300000000',
            'name' => 'Bulacan',
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        DB::table('cities_municipalities')->insert([
            'code' => '0308600000',
            'region_code' => '0300000000',
            'province_code' => '0308000000',
            'name' => 'Sta. Maria',
            'type' => 'municipality',
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        DB::table('barangays')->insert([
            'code' => '0308600001',
            'city_municipality_code' => '0308600000',
            'name' => 'Poblacion',
            'is_active' => true,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
    }

    public function test_a_buyer_cannot_place_an_order_for_a_foreign_country(): void
    {
        $buyer = User::factory()->create();

        $this->actingAs($buyer, 'sanctum')
            ->postJson('/api/orders', [
                'customer' => [
                    'fullName' => 'Buyer Example',
                    'email' => $buyer->email,
                    'phone' => '09123456789',
                    'address' => '10 Main Street',
                    'city' => 'Toronto',
                    'country' => 'Canada',
                ],
                'items' => [['id' => 'seller-1', 'quantity' => 1]],
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('customer.country');
    }

    public function test_checkout_requires_an_eleven_digit_numeric_phone_number(): void
    {
        $buyer = User::factory()->create();

        foreach (['091234567890', '09123ABC789', '0912345678'] as $phone) {
            $this->actingAs($buyer, 'sanctum')
                ->postJson('/api/orders', [
                    'customer' => [
                        'fullName' => 'Buyer Example',
                        'email' => $buyer->email,
                        'phone' => $phone,
                        'address' => '10 Main Street',
                        'city' => 'Sta. Maria',
                        'country' => 'Philippines',
                    ],
                    'items' => [['id' => 'seller-1', 'quantity' => 1]],
                ])
                ->assertUnprocessable()
                ->assertJsonValidationErrors('customer.phone');
        }
    }

    public function test_buyer_orders_are_persisted_and_only_the_seller_can_accept_them(): void
    {
        $buyer = User::factory()->create();
        $seller = User::factory()->create();
        $application = SellerApplication::create([
            'user_id' => $seller->id,
            'shop_name' => 'Sta Maria Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'approved',
            'application_data' => ['shopName' => 'Sta Maria Farm Shop'],
        ]);
        $product = SellerProduct::create([
            'seller_application_id' => $application->id,
            'name' => 'Fresh Tomatoes',
            'category' => 'Agricultural Products',
            'description' => 'Locally grown tomatoes.',
            'price' => 80,
            'unit' => 'per kilo',
            'stock' => 5,
            'is_active' => true,
        ]);

        $checkoutPayload = [
            'customer' => [
                'fullName' => 'Buyer Example',
                'email' => $buyer->email,
                'phone' => '09123456789',
                'address' => '12 Market Road',
                'barangay' => 'Poblacion',
                'city' => 'Sta. Maria',
                'country' => 'Philippines',
                'regionCode' => '0300000000',
                'provinceCode' => '0308000000',
                'cityMunicipalityCode' => '0308600000',
                'barangayCode' => '0308600001',
                'postalCode' => '3022',
            ],
            'items' => [['id' => "seller-{$product->id}", 'quantity' => 2, 'price' => 1]],
        ];
        $idempotencyKey = 'order-test-unique-key';

        $firstResponse = $this->actingAs($buyer, 'sanctum')
            ->withHeader('Idempotency-Key', $idempotencyKey)
            ->postJson('/api/orders', $checkoutPayload)
            ->assertCreated()
            ->assertJsonPath('data.0.status', 'Order placed')
            ->assertJsonPath('data.0.subtotal', 160);

        $this->actingAs($buyer, 'sanctum')
            ->withHeader('Idempotency-Key', $idempotencyKey)
            ->postJson('/api/orders', $checkoutPayload)
            ->assertOk()
            ->assertJsonPath('data.0.id', $firstResponse->json('data.0.id'));

        $this->assertSame(1, Order::count());
        $order = Order::firstOrFail();
        $this->assertSame(3, $product->fresh()->stock);

        $otherBuyer = User::factory()->create();
        $this->actingAs($otherBuyer, 'sanctum')
            ->getJson("/api/orders/{$order->order_number}")
            ->assertNotFound();

        $this->actingAs($seller, 'sanctum')
            ->getJson('/api/seller/orders')
            ->assertOk()
            ->assertJsonPath('data.0.id', $order->order_number)
            ->assertJsonPath('data.0.customer.fullName', 'Buyer Example');

        $this->actingAs($seller, 'sanctum')
            ->patchJson("/api/seller/orders/{$order->order_number}/status", [
                'status' => 'Preparing',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'Preparing');

        $this->actingAs($buyer, 'sanctum')
            ->getJson('/api/orders')
            ->assertOk()
            ->assertJsonPath('data.0.status', 'Preparing');
    }

    public function test_gcash_checkout_creates_one_payment_for_split_orders_and_webhook_confirms_it(): void
    {
        config([
            'hitpay.api_key' => 'test-api-key',
            'hitpay.salt' => 'test-webhook-salt',
            'hitpay.api_url' => 'https://api.sandbox.hit-pay.com',
            'hitpay.frontend_url' => 'http://localhost:5173',
        ]);
        Http::fake([
            'api.sandbox.hit-pay.com/v1/payment-requests' => Http::response([
                'id' => 'hitpay-request-123',
                'url' => 'https://securecheckout.sandbox.hit-pay.com/pay/123',
            ]),
        ]);

        $buyer = User::factory()->create();
        $seller = User::factory()->create();
        $application = SellerApplication::create([
            'user_id' => $seller->id,
            'shop_name' => 'Sta Maria Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'approved',
            'application_data' => ['shopName' => 'Sta Maria Farm Shop'],
        ]);
        $product = SellerProduct::create([
            'seller_application_id' => $application->id,
            'name' => 'Fresh Tomatoes',
            'category' => 'Agricultural Products',
            'description' => 'Locally grown tomatoes.',
            'price' => 80,
            'unit' => 'per kilo',
            'stock' => 5,
            'is_active' => true,
        ]);
        $otherSeller = User::factory()->create();
        $otherApplication = SellerApplication::create([
            'user_id' => $otherSeller->id,
            'shop_name' => 'Second Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'approved',
            'application_data' => ['shopName' => 'Second Farm Shop'],
        ]);
        $otherProduct = SellerProduct::create([
            'seller_application_id' => $otherApplication->id,
            'name' => 'Fresh Cucumbers',
            'category' => 'Agricultural Products',
            'description' => 'Locally grown cucumbers.',
            'price' => 50,
            'unit' => 'per kilo',
            'stock' => 5,
            'is_active' => true,
        ]);

        $checkoutPayload = [
            'customer' => [
                'fullName' => 'Buyer Example',
                'email' => $buyer->email,
                'phone' => '09123456789',
                'address' => '12 Market Road',
                'barangay' => 'Poblacion',
                'city' => 'Sta. Maria',
                'country' => 'Philippines',
                'regionCode' => '0300000000',
                'provinceCode' => '0308000000',
                'cityMunicipalityCode' => '0308600000',
                'barangayCode' => '0308600001',
                'postalCode' => '3022',
            ],
            'items' => [
                ['id' => "seller-{$product->id}", 'quantity' => 2],
                ['id' => "seller-{$otherProduct->id}", 'quantity' => 1],
            ],
            'paymentMethod' => 'GCash',
        ];
        $idempotencyKey = 'gcash-checkout-unique-key';
        $response = $this->actingAs($buyer, 'sanctum')
            ->withHeader('Idempotency-Key', $idempotencyKey)
            ->postJson('/api/orders', $checkoutPayload)
            ->assertCreated()
            ->assertJsonPath('payment.checkoutUrl', 'https://securecheckout.sandbox.hit-pay.com/pay/123');

        $this->actingAs($buyer, 'sanctum')
            ->withHeader('Idempotency-Key', $idempotencyKey)
            ->postJson('/api/orders', $checkoutPayload)
            ->assertOk()
            ->assertJsonPath('data.0.id', $response->json('data.0.id'));

        $attempt = PaymentAttempt::firstOrFail();
        $this->assertSame(1, PaymentAttempt::count());
        $this->assertSame(330.0, (float) $attempt->amount);
        $this->assertSame('pending', $attempt->status);
        $this->assertCount(2, $attempt->orders);
        $this->assertSame(2, Order::where('payment_attempt_id', $attempt->id)->count());
        Http::assertSent(fn ($request) => $request->hasHeader('X-BUSINESS-API-KEY', 'test-api-key')
            && $request['payment_methods[]'] === 'gcash');
        Http::assertSentCount(1);

        $payload = json_encode([
            'reference_number' => $attempt->reference_number,
            'payment_request_id' => 'hitpay-request-123',
            'amount' => '330.00',
            'currency' => 'PHP',
            'status' => 'completed',
        ], JSON_THROW_ON_ERROR);
        $signature = hash_hmac('sha256', $payload, 'test-webhook-salt');
        $this->call(
            'POST',
            '/api/payments/hitpay/webhook',
            [],
            [],
            [],
            ['CONTENT_TYPE' => 'application/json', 'HTTP_HITPAY_SIGNATURE' => 'invalid'],
            $payload
        )->assertUnauthorized();
        $this->assertSame('pending', $attempt->fresh()->status);

        $this->call(
            'POST',
            '/api/payments/hitpay/webhook',
            [],
            [],
            [],
            ['CONTENT_TYPE' => 'application/json', 'HTTP_HITPAY_SIGNATURE' => $signature],
            $payload
        )->assertOk();

        $this->assertSame('paid', $attempt->fresh()->status);
        $this->assertSame(2, Order::where('payment_status', 'paid')->count());
        $this->actingAs($buyer, 'sanctum')
            ->getJson("/api/payments/{$attempt->reference_number}")
            ->assertOk()
            ->assertJsonPath('data.status', 'paid');
        $this->actingAs(User::factory()->create(), 'sanctum')
            ->getJson("/api/payments/{$attempt->reference_number}")
            ->assertNotFound();

        $this->actingAs($seller, 'sanctum')
            ->patchJson('/api/seller/orders/'.Order::firstOrFail()->order_number.'/status', [
                'status' => 'Preparing',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'Preparing');
    }

    public function test_gcash_order_cannot_be_processed_before_verified_payment(): void
    {
        $buyer = User::factory()->create();
        $seller = User::factory()->create();
        $application = SellerApplication::create([
            'user_id' => $seller->id,
            'shop_name' => 'Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'approved',
            'application_data' => ['shopName' => 'Farm Shop'],
        ]);
        $attempt = PaymentAttempt::create([
            'buyer_id' => $buyer->id,
            'reference_number' => 'AFTESTPAYMENT123',
            'amount' => 80,
            'currency' => 'PHP',
            'status' => 'pending',
        ]);
        $order = Order::create([
            'order_number' => 'AFTESTGCASH001',
            'buyer_id' => $buyer->id,
            'payment_attempt_id' => $attempt->id,
            'seller_application_id' => $application->id,
            'customer' => ['fullName' => 'Buyer Example'],
            'items' => [],
            'subtotal' => 80,
            'shipping_fee' => 0,
            'payment_method' => 'GCash',
            'payment_status' => 'pending',
            'status' => 'Order placed',
            'tracking_history' => [],
        ]);

        $this->actingAs($seller, 'sanctum')
            ->patchJson("/api/seller/orders/{$order->order_number}/status", ['status' => 'Preparing'])
            ->assertStatus(409);
    }

    public function test_seller_cannot_update_an_order_belonging_to_another_shop(): void
    {
        $buyer = User::factory()->create();
        $seller = User::factory()->create();
        $otherSeller = User::factory()->create();
        $application = SellerApplication::create([
            'user_id' => $seller->id,
            'shop_name' => 'Original Shop',
            'category' => 'Agricultural Products',
            'status' => 'approved',
            'application_data' => ['shopName' => 'Original Shop'],
        ]);
        SellerApplication::create([
            'user_id' => $otherSeller->id,
            'shop_name' => 'Different Shop',
            'category' => 'Agricultural Products',
            'status' => 'approved',
            'application_data' => ['shopName' => 'Different Shop'],
        ]);
        $order = Order::create([
            'order_number' => 'AFTESTORDER01',
            'buyer_id' => $buyer->id,
            'seller_application_id' => $application->id,
            'customer' => ['fullName' => 'Buyer Example'],
            'items' => [],
            'subtotal' => 0,
            'shipping_fee' => 60,
            'payment_method' => 'Cash on delivery',
            'status' => 'Order placed',
            'tracking_history' => [],
        ]);

        $this->actingAs($otherSeller, 'sanctum')
            ->patchJson("/api/seller/orders/{$order->order_number}/status", [
                'status' => 'Preparing',
            ])
            ->assertNotFound();
    }

    public function test_buyer_can_cancel_a_new_order_and_restore_inventory(): void
    {
        $buyer = User::factory()->create();
        $seller = User::factory()->create();
        $application = SellerApplication::create([
            'user_id' => $seller->id,
            'shop_name' => 'Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'approved',
            'application_data' => ['shopName' => 'Farm Shop'],
        ]);
        $product = SellerProduct::create([
            'seller_application_id' => $application->id,
            'name' => 'Fresh Tomatoes',
            'category' => 'Agricultural Products',
            'description' => 'Locally grown tomatoes.',
            'price' => 80,
            'unit' => 'per kilo',
            'stock' => 3,
            'is_active' => true,
        ]);
        $order = Order::create([
            'order_number' => 'AFTESTORDER02',
            'buyer_id' => $buyer->id,
            'seller_application_id' => $application->id,
            'customer' => ['fullName' => 'Buyer Example'],
            'items' => [['id' => "seller-{$product->id}", 'quantity' => 2]],
            'subtotal' => 160,
            'shipping_fee' => 60,
            'payment_method' => 'Cash on delivery',
            'status' => 'Order placed',
            'tracking_history' => [],
        ]);
        $product->decrement('stock', 2);

        $this->actingAs($buyer, 'sanctum')
            ->postJson("/api/orders/{$order->order_number}/cancellations", [
                'reason' => 'Ordered by mistake',
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'approved');

        $this->assertSame(3, $product->fresh()->stock);
        $this->assertSame('Cancelled', $order->fresh()->status);
    }

    public function test_buyer_cancellation_requires_reason_and_is_rejected_after_shipment(): void
    {
        $buyer = User::factory()->create();
        $seller = User::factory()->create();
        $application = SellerApplication::create([
            'user_id' => $seller->id,
            'shop_name' => 'Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'approved',
            'application_data' => ['shopName' => 'Farm Shop'],
        ]);
        $order = Order::create([
            'order_number' => 'AFTESTORDER04',
            'buyer_id' => $buyer->id,
            'seller_application_id' => $application->id,
            'customer' => ['fullName' => 'Buyer Example'],
            'items' => [],
            'subtotal' => 100,
            'shipping_fee' => 60,
            'payment_method' => 'Cash on delivery',
            'status' => 'Order placed',
            'tracking_history' => [],
        ]);

        $this->actingAs($buyer, 'sanctum')
            ->postJson("/api/orders/{$order->order_number}/cancellations", [])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('reason');

        $order->update(['status' => 'Shipped']);
        $this->postJson("/api/orders/{$order->order_number}/cancellations", [
            'reason' => 'Changed my mind',
        ])->assertStatus(409);
    }

    public function test_paid_gcash_cancellation_requires_admin_approval_and_tracks_refund(): void
    {
        $buyer = User::factory()->create();
        $seller = User::factory()->create();
        $admin = User::factory()->create();
        $admin->forceFill(['is_admin' => true])->save();
        $application = SellerApplication::create([
            'user_id' => $seller->id,
            'shop_name' => 'Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'approved',
            'application_data' => ['shopName' => 'Farm Shop'],
        ]);
        $attempt = PaymentAttempt::create([
            'buyer_id' => $buyer->id,
            'reference_number' => 'AFTESTPAYMENT456',
            'amount' => 160,
            'currency' => 'PHP',
            'status' => 'paid',
        ]);
        $order = Order::create([
            'order_number' => 'AFTESTGCASH002',
            'buyer_id' => $buyer->id,
            'payment_attempt_id' => $attempt->id,
            'seller_application_id' => $application->id,
            'customer' => ['fullName' => 'Buyer Example'],
            'items' => [],
            'subtotal' => 100,
            'shipping_fee' => 60,
            'payment_method' => 'GCash',
            'payment_status' => 'paid',
            'status' => 'Order placed',
            'tracking_history' => [],
        ]);

        $this->actingAs($buyer, 'sanctum')
            ->postJson("/api/orders/{$order->order_number}/cancellations", [
                'reason' => 'Changed my mind',
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'pending');

        $this->actingAs($seller, 'sanctum')
            ->getJson('/api/seller/order-requests')
            ->assertOk()
            ->assertJsonPath('data.cancellations.0.order.id', $order->order_number);

        $cancellation = $order->cancellationRequests()->firstOrFail();
        $this->actingAs($seller, 'sanctum')
            ->postJson("/api/seller/order-requests/cancellation/{$cancellation->id}", [
                'decision' => 'accept',
                'explanation' => 'The order is still in our shop and ready to cancel.',
            ])
            ->assertOk();
        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/admin/cancellations/{$cancellation->id}", [
                'status' => 'approved',
                'adminNote' => 'Cancellation approved. Refund requires HitPay processing.',
            ])
            ->assertOk();

        $refund = RefundTransaction::query()->firstOrFail();
        $this->assertSame('approved', $refund->status);
        $this->assertSame($cancellation->id, $refund->cancellation_id);
        $this->assertSame('Cancelled', $order->fresh()->status);
        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/admin/refunds?status=approved')
            ->assertOk()
            ->assertJsonPath('data.data.0.originalPaymentReference', 'AFTESTPAYMENT456')
            ->assertJsonPath('data.data.0.history.0.action', 'approved');
        $this->actingAs($buyer, 'sanctum')
            ->getJson('/api/orders')
            ->assertOk()
            ->assertJsonPath('data.0.refundTransactions.0.status', 'approved')
            ->assertJsonPath('data.0.cancellationRequests.0.sellerResponse', 'The order is still in our shop and ready to cancel.')
            ->assertJsonPath('data.0.cancellationRequests.0.adminNote', 'Cancellation approved. Refund requires HitPay processing.');
    }

    public function test_seller_can_cancel_a_pre_shipment_order_and_release_reserved_stock(): void
    {
        $buyer = User::factory()->create();
        $seller = User::factory()->create();
        $application = SellerApplication::create([
            'user_id' => $seller->id,
            'shop_name' => 'Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'approved',
            'application_data' => ['shopName' => 'Farm Shop'],
        ]);
        $product = SellerProduct::create([
            'seller_application_id' => $application->id,
            'name' => 'Fresh Tomatoes',
            'category' => 'Agricultural Products',
            'description' => 'Locally grown tomatoes.',
            'price' => 80,
            'unit' => 'per kilo',
            'stock' => 3,
            'is_active' => true,
        ]);
        $order = Order::create([
            'order_number' => 'AFTESTORDER03',
            'buyer_id' => $buyer->id,
            'seller_application_id' => $application->id,
            'customer' => ['fullName' => 'Buyer Example'],
            'items' => [['id' => "seller-{$product->id}", 'quantity' => 2]],
            'subtotal' => 160,
            'shipping_fee' => 60,
            'payment_method' => 'Cash on delivery',
            'status' => 'Preparing',
            'tracking_history' => [],
        ]);
        $product->decrement('stock', 2);

        $this->actingAs($seller, 'sanctum')
            ->patchJson("/api/seller/orders/{$order->order_number}/status", [
                'status' => 'Cancelled',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'Cancelled');

        $this->assertSame(3, $product->fresh()->stock);
    }

    public function test_buyer_can_reorder_available_items_using_current_product_details(): void
    {
        $buyer = User::factory()->create();
        $seller = User::factory()->create();
        $application = SellerApplication::create([
            'user_id' => $seller->id,
            'shop_name' => 'Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'approved',
            'application_data' => ['shopName' => 'Farm Shop'],
        ]);
        $product = SellerProduct::create([
            'seller_application_id' => $application->id,
            'name' => 'Fresh Tomatoes',
            'category' => 'Agricultural Products',
            'description' => 'Locally grown tomatoes.',
            'price' => 95,
            'unit' => 'per kilo',
            'stock' => 5,
            'is_active' => true,
        ]);
        $order = Order::create([
            'order_number' => 'AFREORDER001',
            'buyer_id' => $buyer->id,
            'seller_application_id' => $application->id,
            'customer' => ['fullName' => $buyer->name],
            'items' => [[
                'id' => "seller-{$product->id}",
                'name' => 'Old product name',
                'price' => 80,
                'quantity' => 2,
                'variations' => [],
            ]],
            'subtotal' => 160,
            'shipping_fee' => 60,
            'payment_method' => 'Cash on delivery',
            'status' => 'Delivered',
            'tracking_history' => [],
        ]);

        $this->actingAs($buyer, 'sanctum')
            ->postJson("/api/orders/{$order->order_number}/reorder")
            ->assertOk()
            ->assertJsonPath('data.items.0.id', "seller-{$product->id}")
            ->assertJsonPath('data.items.0.name', 'Fresh Tomatoes')
            ->assertJsonPath('data.items.0.price', 95)
            ->assertJsonPath('data.items.0.quantity', 2)
            ->assertJsonPath('data.unavailable', []);

        $otherBuyer = User::factory()->create();
        $this->actingAs($otherBuyer, 'sanctum')
            ->postJson("/api/orders/{$order->order_number}/reorder")
            ->assertNotFound();
    }
}

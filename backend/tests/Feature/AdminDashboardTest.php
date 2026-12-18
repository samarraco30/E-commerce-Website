<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\RefundTransaction;
use App\Models\SellerApplication;
use App\Models\SellerProduct;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class AdminDashboardTest extends TestCase
{
    use RefreshDatabase;

    private function admin(): User
    {
        $admin = User::factory()->create();
        $admin->forceFill(['is_admin' => true])->save();

        return $admin;
    }

    private function application(User $user, array $details = []): SellerApplication
    {
        return SellerApplication::create([
            'user_id' => $user->id,
            'shop_name' => 'Sta Maria Test Shop',
            'category' => 'Local Products',
            'status' => 'approved',
            'application_data' => $details,
        ]);
    }

    private function product(SellerApplication $application): SellerProduct
    {
        return SellerProduct::create([
            'seller_application_id' => $application->id,
            'name' => 'Test Local Product',
            'category' => 'Local Products',
            'description' => 'A sample product for platform administration.',
            'price' => 100,
            'unit' => 'each',
            'stock' => 10,
            'is_active' => true,
        ]);
    }

    private function customer(User $buyer): array
    {
        return [
            'fullName' => $buyer->name,
            'email' => $buyer->email,
            'phone' => '09123456789',
            'address' => '12 Market Road',
            'barangay' => 'Bagbaguin',
            'city' => 'Santa Maria',
            'country' => 'Philippines',
            'regionCode' => '0300000000',
            'provinceCode' => '0301400000',
            'cityMunicipalityCode' => '0301423000',
            'barangayCode' => '0301423001',
            'postalCode' => '3022',
        ];
    }

    private function order(User $buyer, SellerApplication $application, string $status = 'Delivered'): Order
    {
        return Order::create([
            'order_number' => 'AF'.strtoupper(fake()->unique()->bothify('##########')),
            'buyer_id' => $buyer->id,
            'seller_application_id' => $application->id,
            'customer' => $this->customer($buyer),
            'items' => [['id' => 'seller-1', 'name' => 'Test product', 'price' => 100, 'quantity' => 1]],
            'subtotal' => 100,
            'shipping_fee' => 60,
            'payment_method' => 'Cash on delivery',
            'status' => $status,
            'tracking_history' => [],
        ]);
    }

    public function test_admin_dashboard_and_governance_endpoints_are_restricted_to_admins(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user, 'sanctum')
            ->getJson('/api/admin/dashboard')
            ->assertForbidden();

        $admin = $this->admin();
        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/admin/dashboard')
            ->assertOk()
            ->assertJsonPath('data.metrics.users', 1)
            ->assertJsonPath('data.settings.default_shipping_fee', 60)
            ->assertJsonPath('data.metrics.orders', 0);
    }

    public function test_admin_dashboard_date_filter_limits_metrics_and_monthly_order_data(): void
    {
        Carbon::setTestNow('2026-12-14 10:00:00');

        try {
            $admin = $this->admin();
            $buyer = User::factory()->create();
            $application = $this->application($buyer);
            $olderOrder = $this->order($buyer, $application);
            $olderOrder->forceFill(['created_at' => Carbon::parse('2026-09-14 10:00:00')])->save();
            $recentOrder = $this->order($buyer, $application);
            $recentOrder->forceFill(['created_at' => Carbon::parse('2026-11-14 10:00:00')])->save();

            $this->actingAs($admin, 'sanctum')
                ->getJson('/api/admin/dashboard?period=quarterly')
                ->assertOk()
                ->assertJsonPath('data.period', 'quarterly')
                ->assertJsonPath('data.metrics.orders', 1)
                ->assertJsonCount(3, 'data.monthlyOrders');

            $this->getJson('/api/admin/dashboard?period=annually')
                ->assertOk()
                ->assertJsonPath('data.metrics.orders', 2)
                ->assertJsonCount(12, 'data.monthlyOrders');

            $this->getJson('/api/admin/dashboard?period=10y')->assertUnprocessable();
        } finally {
            Carbon::setTestNow();
        }
    }

    public function test_admin_dashboard_supports_daily_and_custom_date_ranges_for_metrics_and_orders(): void
    {
        Carbon::setTestNow('2026-12-14 10:00:00');

        try {
            $admin = $this->admin();
            $buyer = User::factory()->create();
            $application = $this->application($buyer);
            $todayOrder = $this->order($buyer, $application);
            $yesterdayOrder = $this->order($buyer, $application);
            $yesterdayOrder->forceFill(['created_at' => Carbon::parse('2026-12-13 10:00:00')])->save();
            $novemberOrder = $this->order($buyer, $application);
            $novemberOrder->forceFill(['created_at' => Carbon::parse('2026-11-14 10:00:00')])->save();

            $this->actingAs($admin, 'sanctum')
                ->getJson('/api/admin/dashboard?period=today')
                ->assertOk()
                ->assertJsonPath('data.metrics.orders', 1)
                ->assertJsonPath('data.dateRange.from', '2026-12-14')
                ->assertJsonPath('data.monthlyOrders.0.orders', 1);

            $this->getJson('/api/admin/dashboard?period=yesterday')
                ->assertOk()
                ->assertJsonPath('data.metrics.orders', 1)
                ->assertJsonPath('data.dateRange.from', '2026-12-13');

            $this->getJson('/api/admin/dashboard?period=custom&from=2026-11-01&to=2026-11-30')
                ->assertOk()
                ->assertJsonPath('data.metrics.orders', 1)
                ->assertJsonPath('data.dateRange.to', '2026-11-30')
                ->assertJsonPath('data.monthlyOrders.0.month', 'Nov 2026');

            $this->getJson('/api/admin/transactions?period=custom&from=2026-11-01&to=2026-11-30')
                ->assertOk()
                ->assertJsonPath('data.total', 1)
                ->assertJsonPath('data.data.0.id', $novemberOrder->order_number);

            $this->getJson('/api/admin/dashboard?period=custom&from=2026-12-01&to=2026-11-30')
                ->assertUnprocessable();
        } finally {
            Carbon::setTestNow();
        }
    }

    public function test_admin_top_selling_categories_use_all_orders_in_the_selected_date_range(): void
    {
        Carbon::setTestNow('2026-12-14 10:00:00');

        try {
            $admin = $this->admin();
            $buyer = User::factory()->create();
            $application = $this->application($buyer);

            for ($index = 0; $index < 10; $index++) {
                $this->order($buyer, $application)->forceFill([
                    'created_at' => Carbon::parse('2026-11-20 10:00:00')->addMinutes($index),
                    'items' => [[
                        'id' => 'seller-1',
                        'name' => 'Produce item',
                        'category' => 'Produce',
                        'quantity' => 1,
                    ]],
                ])->save();
            }

            foreach ([1, 2] as $day) {
                $this->order($buyer, $application)->forceFill([
                    'created_at' => Carbon::parse("2026-11-0{$day} 10:00:00"),
                    'items' => [[
                        'id' => 'seller-2',
                        'name' => 'Grain item',
                        'category' => 'Grains',
                        'quantity' => 10,
                    ]],
                ])->save();
            }

            $this->order($buyer, $application)->forceFill([
                'created_at' => Carbon::parse('2026-12-02 10:00:00'),
                'items' => [[
                    'id' => 'seller-3',
                    'name' => 'Bread item',
                    'category' => 'Bread',
                    'quantity' => 100,
                ]],
            ])->save();

            $this->actingAs($admin, 'sanctum')
                ->getJson('/api/admin/dashboard?period=custom&from=2026-11-01&to=2026-11-30')
                ->assertOk()
                ->assertJsonPath('data.topCategories.0.category', 'Grains')
                ->assertJsonPath('data.topCategories.0.quantity', 20)
                ->assertJsonPath('data.topCategories.1.category', 'Produce')
                ->assertJsonPath('data.topCategories.1.quantity', 10)
                ->assertJsonCount(2, 'data.topCategories')
                ->assertJsonPath('data.categoryUnitTotal', 30);
        } finally {
            Carbon::setTestNow();
        }
    }

    public function test_admin_can_verify_and_suspend_a_buyer_and_suspension_revokes_access(): void
    {
        $admin = $this->admin();
        $buyer = User::factory()->create();

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/admin/accounts?search='.$buyer->email)
            ->assertOk()
            ->assertJsonPath('data.data.0.verified', false)
            ->assertJsonPath('data.data.0.suspended', false);

        $this->patchJson("/api/admin/accounts/{$buyer->id}", [
            'verified' => true,
            'suspended' => true,
            'suspensionReason' => 'Review required.',
        ])->assertOk()->assertJsonPath('data.verified', true)->assertJsonPath('data.suspended', true);

        $buyer->refresh();
        $this->actingAs($buyer, 'sanctum')->getJson('/api/orders')->assertForbidden();
        $this->postJson('/api/auth/login', ['email' => $buyer->email, 'password' => 'password'])
            ->assertForbidden();

        $this->actingAs($admin, 'sanctum')->patchJson("/api/admin/accounts/{$buyer->id}", [
            'verified' => true,
            'suspended' => false,
        ])->assertOk()->assertJsonPath('data.suspended', false);
        $buyer->refresh();
        $this->actingAs($buyer, 'sanctum')->getJson('/api/orders')->assertOk();
    }

    public function test_admin_can_edit_and_soft_delete_accounts_without_removing_order_history(): void
    {
        $admin = $this->admin();
        $buyer = User::factory()->create([
            'email' => 'before@example.com',
            'email_verified_at' => now(),
        ]);
        $seller = User::factory()->create();
        $application = $this->application($seller);
        $order = $this->order($buyer, $application);
        $buyer->createToken('test account token');

        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/admin/accounts/{$buyer->id}", [
                'name' => 'Updated Buyer',
                'email' => 'after@example.com',
                'phone' => '09123456789',
            ])
            ->assertOk()
            ->assertJsonPath('data.name', 'Updated Buyer')
            ->assertJsonPath('data.email', 'after@example.com')
            ->assertJsonPath('data.phone', '09123456789');

        $buyer->refresh();
        $this->assertNull($buyer->email_verified_at);

        $this->deleteJson("/api/admin/accounts/{$buyer->id}")
            ->assertOk();

        $this->assertSoftDeleted('users', ['id' => $buyer->id]);
        $this->assertDatabaseHas('orders', ['id' => $order->id, 'buyer_id' => $buyer->id]);
        $this->assertDatabaseMissing('personal_access_tokens', ['tokenable_id' => $buyer->id]);
        $this->getJson('/api/admin/transactions')
            ->assertOk()
            ->assertJsonPath('data.data.0.buyer.name', 'Updated Buyer');
        $this->getJson('/api/admin/accounts?search=after%40example.com')
            ->assertOk()
            ->assertJsonCount(0, 'data.data');

        $adminAccount = $this->admin();
        $this->actingAs(User::factory()->create(), 'sanctum')
            ->deleteJson("/api/admin/accounts/{$adminAccount->id}")
            ->assertForbidden();
        $this->actingAs($admin, 'sanctum')
            ->deleteJson("/api/admin/accounts/{$admin->id}")
            ->assertForbidden();
    }

    public function test_admin_account_list_filters_roles_and_searches_formatted_user_ids(): void
    {
        $admin = $this->admin();
        $buyer = User::factory()->create(['name' => 'Morgan Buyer']);
        $seller = User::factory()->create(['name' => 'Taylor Seller']);
        $this->application($seller);

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/admin/accounts')
            ->assertOk()
            ->assertJsonPath('counts.all', 2)
            ->assertJsonPath('counts.buyers', 1)
            ->assertJsonPath('counts.sellers', 1);

        $this->getJson('/api/admin/accounts?role=buyers')
            ->assertOk()
            ->assertJsonCount(1, 'data.data')
            ->assertJsonPath('data.data.0.id', $buyer->id);

        $this->getJson('/api/admin/accounts?role=sellers')
            ->assertOk()
            ->assertJsonCount(1, 'data.data')
            ->assertJsonPath('data.data.0.id', $seller->id);

        $userId = 'USR-'.str_pad((string) $buyer->id, 4, '0', STR_PAD_LEFT);
        $this->getJson('/api/admin/accounts?search='.$userId)
            ->assertOk()
            ->assertJsonCount(1, 'data.data')
            ->assertJsonPath('data.data.0.id', $buyer->id);
    }

    public function test_admin_can_filter_and_search_seller_applications_and_view_submitted_details(): void
    {
        $admin = $this->admin();
        $pendingUser = User::factory()->create([
            'name' => 'Morgan Applicant',
            'phone' => '09123456789',
        ]);
        $pendingApplication = $this->application($pendingUser, [
            'businessName' => 'North Coffee Roasters',
            'businessAddress' => '12 Market Road',
        ]);
        $pendingApplication->update([
            'shop_name' => 'North Coffee',
            'status' => 'pending',
        ]);

        $approvedApplication = $this->application(User::factory()->create());
        $rejectedApplication = $this->application(User::factory()->create());
        $rejectedApplication->update(['status' => 'rejected']);

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/admin/seller-applications?status=pending&search=North')
            ->assertOk()
            ->assertJsonPath('counts.pending', 1)
            ->assertJsonPath('counts.approved', 1)
            ->assertJsonPath('counts.rejected', 1)
            ->assertJsonPath('counts.all', 3)
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.details.businessName', 'North Coffee Roasters')
            ->assertJsonPath('data.0.applicant.name', 'Morgan Applicant')
            ->assertJsonPath('data.0.applicant.phone', '09123456789');

        $this->getJson('/api/admin/seller-applications?status=approved')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $approvedApplication->id);

        $this->getJson('/api/admin/seller-applications?status=all&search=SA-'.str_pad((string) $pendingApplication->id, 4, '0', STR_PAD_LEFT))
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $pendingApplication->id);
    }

    public function test_admin_cannot_approve_seller_until_all_review_checklist_items_are_confirmed(): void
    {
        $admin = $this->admin();
        $application = $this->application(User::factory()->create());
        $application->update(['status' => 'pending']);

        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/admin/seller-applications/{$application->id}", [
                'status' => 'approved',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors([
                'reviewChecklist.identityMatches',
                'reviewChecklist.businessAddressValid',
                'reviewChecklist.productsComply',
            ]);

        $this->patchJson("/api/admin/seller-applications/{$application->id}", [
            'status' => 'approved',
            'reviewChecklist' => [
                'identityMatches' => true,
                'businessAddressValid' => true,
                'productsComply' => false,
            ],
        ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('reviewChecklist.productsComply');

        $this->patchJson("/api/admin/seller-applications/{$application->id}", [
            'status' => 'approved',
            'reviewChecklist' => [
                'identityMatches' => true,
                'businessAddressValid' => true,
                'productsComply' => true,
            ],
        ])
            ->assertOk()
            ->assertJsonPath('data.status', 'approved');
    }

    public function test_admin_can_archive_restore_and_reconsider_seller_applications(): void
    {
        $admin = $this->admin();
        $approvedSeller = User::factory()->create();
        $approvedApplication = $this->application($approvedSeller);
        $this->product($approvedApplication);
        $rejectedApplication = $this->application(User::factory()->create());
        $rejectedApplication->update(['status' => 'rejected']);

        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/admin/seller-applications/{$approvedApplication->id}/archive")
            ->assertOk()
            ->assertJsonPath('data.status', 'archived')
            ->assertJsonPath('data.archivedStatus', 'approved');
        $this->getJson('/api/marketplace/products')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/admin/seller-applications?status=all')
            ->assertOk()
            ->assertJsonPath('counts.all', 2)
            ->assertJsonCount(2, 'data');

        $this->patchJson("/api/admin/seller-applications/{$approvedApplication->id}/restore")
            ->assertOk()
            ->assertJsonPath('data.status', 'approved')
            ->assertJsonPath('data.archivedStatus', null);
        $this->getJson('/api/marketplace/products')->assertOk()->assertJsonCount(1, 'data');

        $this->patchJson("/api/admin/seller-applications/{$rejectedApplication->id}", [
            'status' => 'pending',
        ])->assertOk()->assertJsonPath('data.status', 'pending');

        $this->actingAs(User::factory()->create(), 'sanctum')
            ->patchJson("/api/admin/seller-applications/{$rejectedApplication->id}/archive")
            ->assertForbidden();
        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/admin/seller-applications/{$rejectedApplication->id}/archive")
            ->assertConflict();
    }

    public function test_admin_can_filter_suspended_sellers_and_archived_applications_directly(): void
    {
        $admin = $this->admin();
        $suspendedSeller = User::factory()->create();
        $suspendedApplication = $this->application($suspendedSeller);
        $archivedApplication = $this->application(User::factory()->create());
        $archivedApplication->update(['status' => 'rejected']);

        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/admin/accounts/{$suspendedSeller->id}", [
                'verified' => false,
                'suspended' => true,
                'suspensionReason' => 'Policy review.',
            ])
            ->assertOk();
        $this->patchJson("/api/admin/seller-applications/{$archivedApplication->id}/archive")
            ->assertOk();

        $this->getJson('/api/admin/seller-applications?status=approved&state=suspended')
            ->assertOk()
            ->assertJsonPath('counts.suspended', 1)
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $suspendedApplication->id);
        $this->getJson('/api/admin/seller-applications?status=all&state=archived')
            ->assertOk()
            ->assertJsonPath('counts.archived', 1)
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $archivedApplication->id);
    }

    public function test_rapid_cancellations_flag_an_account_and_the_flag_can_be_cleared_without_restoring_access(): void
    {
        $admin = $this->admin();
        $buyer = User::factory()->create(['email' => 'flagged@example.com']);
        $seller = User::factory()->create();
        $application = $this->application($seller);

        for ($cancellation = 0; $cancellation < 3; $cancellation++) {
            $this->order($buyer, $application, 'Cancelled');
        }

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/admin/accounts?search=flagged%40example.com')
            ->assertOk()
            ->assertJsonPath('data.data.0.flagged', false)
            ->assertJsonPath('data.data.0.recentCancellationsCount', 0);

        for ($cancellation = 0; $cancellation < 2; $cancellation++) {
            $order = $this->order($buyer, $application, 'Cancelled');
            $order->cancellationRequests()->create([
                'buyer_id' => $buyer->id,
                'reason' => 'Other',
                'status' => 'approved',
                'reviewed_at' => now(),
            ]);
        }

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/admin/accounts?search=flagged%40example.com')
            ->assertOk()
            ->assertJsonPath('data.data.0.flagged', false)
            ->assertJsonPath('data.data.0.recentCancellationsCount', 2);

        $order = $this->order($buyer, $application, 'Cancelled');
        $order->cancellationRequests()->create([
            'buyer_id' => $buyer->id,
            'reason' => 'Other',
            'status' => 'approved',
            'reviewed_at' => now(),
        ]);

        $this->actingAs($admin, 'sanctum')->patchJson("/api/admin/accounts/{$buyer->id}", [
            'verified' => false,
            'suspended' => true,
            'suspensionReason' => 'Separate access restriction.',
        ])->assertOk();

        $this->getJson('/api/admin/accounts?search=flagged%40example.com')
            ->assertOk()
            ->assertJsonPath('data.data.0.flagged', true)
            ->assertJsonPath('data.data.0.recentCancellationsCount', 3);

        $this->getJson('/api/admin/accounts?status=flagged&search=flagged%40example.com')
            ->assertOk()
            ->assertJsonCount(1, 'data.data');

        $this->deleteJson("/api/admin/accounts/{$buyer->id}/flag")
            ->assertOk()
            ->assertJsonPath('data.flagged', false)
            ->assertJsonPath('data.suspended', true);

        $this->getJson('/api/admin/accounts?search=flagged%40example.com')
            ->assertOk()
            ->assertJsonPath('data.data.0.flagged', false)
            ->assertJsonPath('data.data.0.suspended', true);

        $this->getJson('/api/admin/accounts?status=flagged&search=flagged%40example.com')
            ->assertOk()
            ->assertJsonCount(0, 'data.data');
    }

    public function test_admin_can_restrict_and_restore_a_product_listing(): void
    {
        $admin = $this->admin();
        $seller = User::factory()->create();
        $application = $this->application($seller);
        $product = $this->product($application);

        $this->getJson('/api/marketplace/products')->assertOk()->assertJsonCount(1, 'data');
        $this->actingAs($admin, 'sanctum')
            ->patchJson("/api/admin/products/{$product->id}/moderation", [
                'suspended' => true,
                'reasonCategory' => 'misleading_listing',
                'note' => 'Listing needs compliance review.',
            ])
            ->assertOk()
            ->assertJsonPath('data.suspended', true);
        $this->getJson('/api/marketplace/products')->assertOk()->assertJsonCount(0, 'data');

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/admin/products?status=suspended')
            ->assertOk()
            ->assertJsonPath('data.data.0.moderationReason', 'Misleading price or description: Listing needs compliance review.');
        $this->getJson("/api/admin/products/{$product->id}/moderation-history")
            ->assertOk()
            ->assertJsonPath('data.0.action', 'restricted')
            ->assertJsonPath('data.0.adminName', $admin->name);
        $this->actingAs($seller, 'sanctum')
            ->getJson('/api/seller/dashboard')
            ->assertOk()
            ->assertJsonPath('products.0.adminSuspended', true)
            ->assertJsonPath('products.0.moderationReason', 'Misleading price or description: Listing needs compliance review.');
        $this->actingAs($admin, 'sanctum');
        $this->patchJson("/api/admin/products/{$product->id}/moderation", ['suspended' => false])
            ->assertOk()
            ->assertJsonPath('data.suspended', false);
        $this->getJson("/api/admin/products/{$product->id}/moderation-history")
            ->assertOk()
            ->assertJsonPath('data.0.action', 'reinstated')
            ->assertJsonPath('data.1.action', 'restricted');
        $this->getJson('/api/marketplace/products')->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_admin_account_product_and_seller_lists_show_at_most_ten_records_per_page(): void
    {
        $admin = $this->admin();

        for ($index = 0; $index < 11; $index++) {
            $seller = User::factory()->create();
            $application = $this->application($seller);
            $this->product($application);
        }

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/admin/accounts')
            ->assertOk()
            ->assertJsonPath('data.per_page', 10)
            ->assertJsonCount(10, 'data.data');

        $this->getJson('/api/admin/products')
            ->assertOk()
            ->assertJsonPath('data.per_page', 10)
            ->assertJsonCount(10, 'data.data');

        $this->getJson('/api/admin/seller-applications?status=all')
            ->assertOk()
            ->assertJsonPath('pagination.perPage', 10)
            ->assertJsonCount(10, 'data');
    }

    public function test_admin_search_is_case_insensitive_across_accounts_products_and_transactions(): void
    {
        $admin = $this->admin();
        $buyer = User::factory()->create(['name' => 'Marie Buyer']);
        $seller = User::factory()->create();
        $application = $this->application($seller);
        $this->product($application);
        $order = $this->order($buyer, $application);

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/admin/accounts?search=marie')
            ->assertOk()
            ->assertJsonPath('data.data.0.name', 'Marie Buyer');
        $this->getJson('/api/admin/products?search=TEST%20LOCAL%20PRODUCT')
            ->assertOk()
            ->assertJsonPath('data.data.0.name', 'Test Local Product');
        $this->getJson('/api/admin/products?category=Local%20Products&status=active')
            ->assertOk()
            ->assertJsonPath('data.data.0.name', 'Test Local Product');
        $this->getJson('/api/admin/transactions?search='.strtolower($order->order_number))
            ->assertOk()
            ->assertJsonPath('data.data.0.id', $order->order_number);
    }

    public function test_platform_settings_control_buyer_verification_returns_and_shipping(): void
    {
        $this->assertSame(0, Artisan::call('psgc:sync'), Artisan::output());

        $admin = $this->admin();
        $buyer = User::factory()->create();
        $seller = User::factory()->create();
        $application = $this->application($seller);
        $product = $this->product($application);

        $this->actingAs($admin, 'sanctum')->patchJson('/api/admin/settings', [
            'default_shipping_fee' => 25,
            'buyer_verification_required' => true,
            'returns_enabled' => true,
            'return_window_days' => 14,
            'suspicious_order_amount' => 5000,
            'support_email' => 'support@example.com',
        ])->assertOk();

        $payload = ['customer' => $this->customer($buyer), 'items' => [['id' => "seller-{$product->id}", 'quantity' => 1]]];
        $this->actingAs($buyer, 'sanctum')->postJson('/api/orders', $payload)->assertForbidden();

        $this->actingAs($admin, 'sanctum')->patchJson("/api/admin/accounts/{$buyer->id}", [
            'verified' => true,
            'suspended' => false,
        ])->assertOk();
        $buyer->refresh();
        $created = $this->actingAs($buyer, 'sanctum')->postJson('/api/orders', $payload)
            ->assertCreated()
            ->assertJsonPath('data.0.shippingFee', 25);
        $orderNumber = $created->json('data.0.id');
        $order = Order::query()->where('order_number', $orderNumber)->firstOrFail();
        $order->update(['status' => 'Delivered', 'payment_status' => 'paid']);

        $return = $this->postJson("/api/orders/{$orderNumber}/returns", [
            'reason' => 'Damaged item received',
            'description' => 'The item arrived damaged and cannot be used.',
            'refundType' => 'full',
            'resolutionType' => 'return_and_refund',
            'refundDestination' => 'Verified manual refund destination',
        ])->assertCreated()->assertJsonPath('data.status', 'pending');

        $adminReturn = $this->actingAs($admin, 'sanctum')
            ->getJson('/api/admin/returns?status=pending')
            ->assertOk()
            ->assertJsonPath('data.data.0.order.id', $orderNumber);
        $requestId = $adminReturn->json('data.data.0.id');
        $this->patchJson("/api/admin/returns/{$requestId}", [
            'status' => 'under_review',
            'adminNote' => 'We are checking the return request.',
        ])->assertOk();
        $this->patchJson("/api/admin/returns/{$requestId}", [
            'status' => 'approved',
            'adminNote' => 'Return approved for manual COD refund review.',
        ])->assertOk();

        $this->actingAs($buyer, 'sanctum')->getJson('/api/orders')
            ->assertOk()
            ->assertJsonPath('data.0.returnRequest.status', 'approved')
            ->assertJsonPath('data.0.returnRequest.adminNote', 'Return approved for manual COD refund review.')
            ->assertJsonPath('data.0.returnRequest.refundStatus', 'approved');

        $refundId = $this->actingAs($admin, 'sanctum')
            ->getJson('/api/admin/refunds?status=approved')
            ->assertOk()
            ->assertJsonPath('data.data.0.paymentMethod', 'Cash on delivery')
            ->json('data.data.0.id');
        $this->patchJson("/api/admin/refunds/{$refundId}", [
            'status' => 'processing',
            'note' => 'The manual transfer is being arranged.',
        ])->assertOk()->assertJsonPath('data.status', 'processing');
        $this->patchJson("/api/admin/refunds/{$refundId}", [
            'status' => 'refunded',
            'referenceNumber' => 'COD-REF-001',
            'verified' => true,
            'note' => 'Manual transfer verified against the bank confirmation.',
        ])->assertOk()->assertJsonPath('data.status', 'refunded');
        $this->getJson('/api/admin/refunds?status=refunded')
            ->assertOk()
            ->assertJsonPath('data.data.0.history.0.action', 'approved')
            ->assertJsonPath('data.data.0.history.1.action', 'processing')
            ->assertJsonPath('data.data.0.history.2.action', 'refunded');

        $gcashOrder = $this->order($buyer, $application);
        $gcashOrder->update(['payment_method' => 'GCash', 'payment_status' => 'paid']);
        $gcashRefund = RefundTransaction::create([
            'order_id' => $gcashOrder->id,
            'payment_method' => 'GCash',
            'amount' => 160,
            'status' => 'processing',
            'idempotency_key' => 'test-gcash-refund-'.$gcashOrder->id,
        ]);
        $this->patchJson("/api/admin/refunds/{$gcashRefund->id}", [
            'status' => 'refunded',
            'referenceNumber' => 'HITPAY-REF-001',
            'note' => 'Attempting a direct completion.',
        ])->assertStatus(409);

        $this->assertSame(1, $return->json('data.id'));
    }

    public function test_admin_can_download_a_transaction_report(): void
    {
        $admin = $this->admin();
        $buyer = User::factory()->create();
        $seller = User::factory()->create();
        $application = $this->application($seller);
        $this->order($buyer, $application);

        $this->actingAs($admin, 'sanctum')
            ->get('/api/admin/transactions/report.csv')
            ->assertOk()
            ->assertHeader('content-type', 'text/csv; charset=UTF-8');
    }
}

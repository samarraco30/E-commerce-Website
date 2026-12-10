<?php

namespace Database\Seeders;

use App\Models\SellerApplication;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class DemoMarketplaceProductsSeeder extends Seeder
{
    public function run(): void
    {
        DB::transaction(function (): void {
            $user = User::query()->firstOrNew([
                'email' => 'demo-seller@tuklas.local',
            ]);

            if (! $user->exists) {
                $user->forceFill([
                    'name' => 'Tuklas Demo Seller',
                    'password' => Str::random(64),
                    'email_verified_at' => now(),
                    'is_admin' => false,
                    'is_verified' => true,
                    'is_suspended' => false,
                ])->save();
            }

            $sellerApplication = SellerApplication::query()->firstOrNew([
                'user_id' => $user->id,
            ]);
            $sellerApplication->forceFill([
                'shop_name' => 'Tuklas Demo Store',
                'category' => 'Local Products',
                'status' => 'approved',
                'application_data' => [
                    'description' => 'Sample products for marketplace demonstration.',
                    'shippingFee' => 60,
                ],
            ])->save();

            foreach ($this->products() as $product) {
                $sellerApplication->products()->updateOrCreate(
                    ['sku' => $product['sku']],
                    $product
                );
            }
        });
    }

    private function products(): array
    {
        $demoNotice = 'DEMO LISTING: Price, stock, and description are placeholders. Confirm seller details before launch.';

        return [
            [
                'sku' => 'TUKLAS-DEMO-AGRI-PRODUCE',
                'name' => 'Seasonal Farm Produce Bundle',
                'category' => 'Agricultural Products',
                'description' => "{$demoNotice} A small bundle of fresh seasonal produce for everyday meals.",
                'price' => 199,
                'unit' => 'per bundle',
                'stock' => 10,
                'image_url' => '/images/landing-fresh-produce.jpg',
                'is_active' => true,
            ],
            [
                'sku' => 'TUKLAS-DEMO-CHILI-OIL',
                'name' => 'Local Chili Oil',
                'category' => 'Food & Beverages',
                'description' => "{$demoNotice} Small-batch chili oil for adding local flavor to meals.",
                'price' => 120,
                'unit' => 'per bottle',
                'stock' => 10,
                'image_url' => '/images/products/demo-chili-oil.jpg',
                'is_active' => true,
            ],
            [
                'sku' => 'TUKLAS-DEMO-PUTO',
                'name' => 'Traditional Puto Rice Cakes',
                'category' => 'Local Delicacies',
                'description' => "{$demoNotice} Soft puto rice cakes prepared for merienda or sharing.",
                'price' => 90,
                'unit' => 'per pack',
                'stock' => 10,
                'image_url' => '/images/products/puto-rice-cakes.jpg',
                'is_active' => true,
            ],
            [
                'sku' => 'TUKLAS-DEMO-ABANIKO-BAG',
                'name' => 'Abaniko Woven Bag',
                'category' => 'Handicrafts',
                'description' => "{$demoNotice} A handwoven bag made by local artisans.",
                'price' => 450,
                'unit' => 'per piece',
                'stock' => 10,
                'image_url' => '/images/products/demo-abaniko-bag.jpg',
                'is_active' => true,
            ],
            [
                'sku' => 'TUKLAS-DEMO-BROWN-EGGS',
                'name' => 'Fresh Brown Eggs - 12-Piece Tray',
                'category' => 'Poultry & Chicken',
                'description' => "{$demoNotice} A tray of fresh brown eggs for cooking and baking.",
                'price' => 110,
                'unit' => 'per 12-piece tray',
                'stock' => 10,
                'image_url' => '/images/products/fresh-brown-eggs-tray.jpg',
                'is_active' => true,
            ],
            [
                'sku' => 'TUKLAS-DEMO-BANANA-CHIPS',
                'name' => 'Banana Chips Gift Pack',
                'category' => 'Pasalubong',
                'description' => "{$demoNotice} Crisp banana chips packed as a local snack or pasalubong.",
                'price' => 75,
                'unit' => 'per pack',
                'stock' => 10,
                'image_url' => '/images/products/demo-banana-chips.jpg',
                'is_active' => true,
            ],
        ];
    }
}

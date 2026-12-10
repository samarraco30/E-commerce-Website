<?php

namespace App\Services;

use App\Models\SellerProduct;

class OrderInventoryReservation
{
    public function restore(array $items): void
    {
        $groupedItems = collect($items)->groupBy(
            fn (array $item) => (int) substr($item['id'], strlen('seller-'))
        );

        foreach ($groupedItems as $productId => $productItems) {
            $product = SellerProduct::query()->whereKey($productId)->lockForUpdate()->first();
            if (! $product) {
                continue;
            }

            $combinations = $product->variation_combinations ?? [];
            if (! $combinations) {
                $product->increment('stock', $productItems->sum('quantity'));

                continue;
            }

            foreach ($productItems->groupBy(fn (array $item) => $this->variationKey($item['variations'] ?? [])) as $key => $variantItems) {
                $found = false;
                foreach ($combinations as &$variant) {
                    if ($this->variationKey($variant['options']) === $key) {
                        $variant['stock'] += $variantItems->sum('quantity');
                        $found = true;
                        break;
                    }
                }
                unset($variant);
                abort_unless($found, 409, 'A variation in this order is no longer listed, so its reserved stock cannot be restored.');
            }

            $product->update([
                'variation_combinations' => $combinations,
                'stock' => array_sum(array_column($combinations, 'stock')),
            ]);
        }
    }

    private function variationKey(array $options): string
    {
        return json_encode(collect($options)->sortBy('name')->values()->all(), JSON_THROW_ON_ERROR);
    }
}

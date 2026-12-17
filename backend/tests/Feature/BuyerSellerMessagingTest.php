<?php

namespace Tests\Feature;

use App\Models\BuyerSellerMessage;
use App\Models\SellerApplication;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class BuyerSellerMessagingTest extends TestCase
{
    use RefreshDatabase;

    public function test_buyer_and_seller_can_exchange_messages(): void
    {
        $buyer = User::factory()->create();
        [$seller, $application] = $this->approvedSeller();

        $startResponse = $this->actingAs($buyer)->postJson('/api/messages', [
            'sellerApplicationId' => $application->id,
            'body' => 'Hello, is this product available?',
        ])->assertCreated()
            ->assertJsonPath('data.conversation.shopName', 'Sta Maria Farm Shop')
            ->assertJsonPath('data.message.isMine', true);

        $conversationId = $startResponse->json('data.conversation.id');
        $messageId = $startResponse->json('data.message.id');

        $this->actingAs($seller)->getJson('/api/messages')
            ->assertOk()
            ->assertJsonPath('data.0.otherParticipantName', $buyer->name)
            ->assertJsonPath('data.0.buyerId', $buyer->id)
            ->assertJsonPath('data.0.unreadCount', 1);

        $this->actingAs($seller)->getJson("/api/messages/{$conversationId}")
            ->assertOk()
            ->assertJsonPath('data.messages.0.body', 'Hello, is this product available?')
            ->assertJsonPath('data.messages.0.isMine', false);

        $this->assertNotNull(BuyerSellerMessage::findOrFail($messageId)->read_at);

        $this->actingAs($seller)->postJson("/api/messages/{$conversationId}/messages", [
            'body' => 'Yes, it is available.',
        ])->assertCreated()
            ->assertJsonPath('data.isMine', true);

        $this->actingAs($buyer)->getJson("/api/messages/{$conversationId}")
            ->assertOk()
            ->assertJsonPath('data.messages.1.body', 'Yes, it is available.')
            ->assertJsonPath('data.messages.1.senderName', $seller->name);
    }

    public function test_users_cannot_read_other_users_conversations_or_contact_unapproved_sellers(): void
    {
        $buyer = User::factory()->create();
        $otherBuyer = User::factory()->create();
        [, $application] = $this->approvedSeller();

        $conversationId = $this->actingAs($buyer)->postJson('/api/messages', [
            'sellerApplicationId' => $application->id,
            'body' => 'I have a question.',
        ])->assertCreated()->json('data.conversation.id');

        $this->actingAs($otherBuyer)->getJson("/api/messages/{$conversationId}")
            ->assertNotFound();

        $pendingSeller = User::factory()->create();
        $pendingApplication = SellerApplication::create([
            'user_id' => $pendingSeller->id,
            'shop_name' => 'Pending Shop',
            'category' => 'Agricultural Products',
            'status' => 'pending',
            'application_data' => ['shopName' => 'Pending Shop'],
        ]);

        $this->actingAs($buyer)->postJson('/api/messages', [
            'sellerApplicationId' => $pendingApplication->id,
            'body' => 'Hello.',
        ])->assertNotFound();
    }

    private function approvedSeller(): array
    {
        $seller = User::factory()->create();
        $application = SellerApplication::create([
            'user_id' => $seller->id,
            'shop_name' => 'Sta Maria Farm Shop',
            'category' => 'Agricultural Products',
            'status' => 'approved',
            'application_data' => ['shopName' => 'Sta Maria Farm Shop'],
        ]);

        return [$seller, $application];
    }
}

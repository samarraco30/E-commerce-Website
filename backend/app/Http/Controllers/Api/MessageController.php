<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\BuyerSellerConversation;
use App\Models\BuyerSellerMessage;
use App\Models\SellerApplication;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class MessageController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $query = BuyerSellerConversation::query()
            ->with([
                'buyer:id,name',
                'sellerApplication:id,user_id,shop_name',
                'latestMessage',
                'latestMessage.sender:id,name',
            ])
            ->where('buyer_id', $user->id);

        $sellerApplicationId = $user->sellerApplication()
            ->where('status', 'approved')
            ->value('id');

        if ($sellerApplicationId) {
            $query->orWhere('seller_application_id', $sellerApplicationId);
        }

        $conversations = $query
            ->orderByDesc('last_message_at')
            ->orderByDesc('id')
            ->get();

        return response()->json([
            'data' => $conversations
                ->map(fn (BuyerSellerConversation $conversation) => $this->conversationData($conversation, $user))
                ->values(),
        ]);
    }

    public function start(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'sellerApplicationId' => ['required', 'integer', 'min:1'],
            'body' => ['required', 'string', 'max:5000'],
        ]);
        $user = $request->user();
        $sellerApplication = SellerApplication::query()
            ->where('status', 'approved')
            ->findOrFail($validated['sellerApplicationId']);

        abort_if(
            (int) $sellerApplication->user_id === (int) $user->id,
            422,
            'You cannot start a conversation with your own shop.'
        );

        [$conversation, $message] = DB::transaction(function () use ($user, $sellerApplication, $validated) {
            $conversation = BuyerSellerConversation::query()->firstOrCreate([
                'buyer_id' => $user->id,
                'seller_application_id' => $sellerApplication->id,
            ]);
            $message = $conversation->messages()->create([
                'sender_id' => $user->id,
                'body' => $validated['body'],
            ]);
            $conversation->update(['last_message_at' => $message->created_at]);

            return [$conversation, $message];
        });

        $conversation->load([
            'buyer:id,name',
            'sellerApplication:id,user_id,shop_name',
            'latestMessage',
            'latestMessage.sender:id,name',
        ]);
        $message->load('sender:id,name');

        return response()->json([
            'data' => [
                'conversation' => $this->conversationData($conversation, $user),
                'message' => $this->messageData($message, $user),
            ],
        ], 201);
    }

    public function show(Request $request, int $conversationId): JsonResponse
    {
        $user = $request->user();
        $conversation = $this->accessibleConversations($user)
            ->whereKey($conversationId)
            ->firstOrFail();

        $conversation->messages()
            ->where('sender_id', '!=', $user->id)
            ->whereNull('read_at')
            ->update(['read_at' => now()]);

        $messages = $conversation->messages()
            ->with('sender:id,name')
            ->orderBy('id')
            ->get();

        return response()->json([
            'data' => [
                'conversation' => $this->conversationData($conversation, $user),
                'messages' => $messages
                    ->map(fn (BuyerSellerMessage $message) => $this->messageData($message, $user))
                    ->values(),
            ],
        ]);
    }

    public function send(Request $request, int $conversationId): JsonResponse
    {
        $validated = $request->validate([
            'body' => ['required', 'string', 'max:5000'],
        ]);
        $user = $request->user();
        $conversation = $this->accessibleConversations($user)
            ->whereKey($conversationId)
            ->firstOrFail();

        $message = DB::transaction(function () use ($conversation, $user, $validated) {
            $message = $conversation->messages()->create([
                'sender_id' => $user->id,
                'body' => $validated['body'],
            ]);
            $conversation->update(['last_message_at' => $message->created_at]);

            return $message;
        });

        $message->load('sender:id,name');

        return response()->json([
            'data' => $this->messageData($message, $user),
        ], 201);
    }

    private function accessibleConversations(User $user): Builder
    {
        $sellerApplicationId = $user->sellerApplication()
            ->where('status', 'approved')
            ->value('id');

        return BuyerSellerConversation::query()
            ->with([
                'buyer:id,name',
                'sellerApplication:id,user_id,shop_name',
                'latestMessage',
                'latestMessage.sender:id,name',
            ])
            ->where(function (Builder $query) use ($user, $sellerApplicationId) {
                $query->where('buyer_id', $user->id);

                if ($sellerApplicationId) {
                    $query->orWhere('seller_application_id', $sellerApplicationId);
                }
            });
    }

    private function conversationData(BuyerSellerConversation $conversation, User $user): array
    {
        $isSeller = (int) $conversation->sellerApplication->user_id === (int) $user->id;
        $latestMessage = $conversation->latestMessage;

        return [
            'id' => $conversation->id,
            'buyerId' => $conversation->buyer_id,
            'sellerApplicationId' => $conversation->seller_application_id,
            'shopName' => $conversation->sellerApplication->shop_name,
            'otherParticipantName' => $isSeller
                ? ($conversation->buyer?->name ?? 'Deleted customer')
                : $conversation->sellerApplication->shop_name,
            'isSeller' => $isSeller,
            'lastMessageAt' => $conversation->last_message_at?->toISOString(),
            'unreadCount' => $conversation->messages()
                ->where('sender_id', '!=', $user->id)
                ->whereNull('read_at')
                ->count(),
            'latestMessage' => $latestMessage
                ? $this->messageData($latestMessage, $user)
                : null,
        ];
    }

    private function messageData(BuyerSellerMessage $message, User $user): array
    {
        return [
            'id' => $message->id,
            'senderId' => $message->sender_id,
            'senderName' => $message->sender->name,
            'body' => $message->body,
            'sentAt' => $message->created_at?->toISOString(),
            'readAt' => $message->read_at?->toISOString(),
            'isMine' => (int) $message->sender_id === (int) $user->id,
        ];
    }
}

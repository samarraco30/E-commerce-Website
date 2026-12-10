<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AdminRefundAction extends Model
{
    protected $fillable = [
        'refund_transaction_id',
        'admin_id',
        'action',
        'note',
        'reference_number',
    ];

    public function refundTransaction(): BelongsTo
    {
        return $this->belongsTo(RefundTransaction::class);
    }

    public function admin(): BelongsTo
    {
        return $this->belongsTo(User::class, 'admin_id');
    }
}

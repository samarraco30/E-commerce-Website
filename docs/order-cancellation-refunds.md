# Order cancellation, return, and refund workflows

The workflow supports only **Cash on delivery** and **GCash**. Apply the migration from the backend directory:

```powershell
php artisan migrate
```

## Buyer endpoints

- `POST /api/orders/{orderNumber}/cancellations` requests cancellation. A reason is required; optional `description` is limited to 2,000 characters. An unpaid COD order is cancelled automatically before shipment. GCash requests require review.
- `POST /api/orders/{orderNumber}/returns` creates a delivered-order return/refund request. It requires `reason`, `description` (10–3,000 characters), `refundType` (`full` or `partial`), and `resolutionType` (`refund_only` or `return_and_refund`). Partial requests also require `requestedAmount`. COD requests require a `refundDestination` for admin review.
- Return evidence is optional: up to five JPEG, PNG, WebP, MP4, or WebM files, up to 20 MB each. Files remain on private local storage and are not exposed as public URLs.

The order history response includes cancellation decisions, return/refund status, and refund transactions. Refund destinations are encrypted at rest.

## Seller and administrator endpoints

- Sellers list requests with `GET /api/seller/order-requests` and respond with `POST /api/seller/order-requests/{cancellation|return}/{id}`, providing `decision` (`accept` or `dispute`) and an explanation. This records the seller's position; administrators make the final decision.
- Administrators review cancellation requests at `GET /api/admin/cancellations` and decide with `PATCH /api/admin/cancellations/{id}`.
- Administrators review returns at `GET /api/admin/returns` and decide with `PATCH /api/admin/returns/{id}`.
- Administrators review refunds at `GET /api/admin/refunds` and update their processing record with `PATCH /api/admin/refunds/{id}`.
- Evidence is downloaded through `GET /api/admin/return-evidence/{id}`. Access is limited to administrators and the order's seller.

COD refunds are manual. An administrator must record a reference and explicitly confirm that the payment was sent and verified before the refund becomes `refunded`. Unpaid COD cancellation does not create a refund.

GCash payments are confirmed only by the signed HitPay payment webhook. The current HitPay integration does not have a verified, documented refund endpoint or refund-confirmation webhook. Approved GCash refunds can be initiated through the HitPay merchant dashboard and tracked with a provider reference, but this application will **not** mark them refunded without provider confirmation. Do not treat a screenshot or an administrator's manual action as provider confirmation.

Order status and refund status are separate. Refund transactions use idempotency keys to prevent duplicate creation, and administrator refund actions are retained as history.

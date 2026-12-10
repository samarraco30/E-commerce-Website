# HitPay GCash payments

Checkout keeps cash on delivery and adds GCash through HitPay. The backend
creates one payment request for the entire cart, including carts split into
separate seller orders. Seller fulfillment stays blocked until a signed HitPay
webhook confirms payment. A browser redirect alone never marks an order paid.

## Configure credentials

Add these values to `backend/.env`; never place the API key or webhook salt in
frontend variables:

```dotenv
HITPAY_API_KEY=your_hitpay_business_api_key
HITPAY_SALT=your_hitpay_webhook_signing_salt
HITPAY_API_URL=https://api.hit-pay.com
FRONTEND_URL=https://your-store.example
```

In the HitPay dashboard, configure the payment-request webhook to the public
HTTPS endpoint:

```text
https://your-backend.example/api/payments/hitpay/webhook
```

Copy its signing salt to `HITPAY_SALT`. The endpoint verifies the signature
against the raw request body and checks the payment request ID, reference,
amount, and currency before changing order payment states. The buyer's
authenticated status endpoint is `GET /api/payments/{referenceNumber}`.

For sandbox testing, set:

```dotenv
HITPAY_API_URL=https://api.sandbox.hit-pay.com
```

HitPay sandbox does not support GCash, so it cannot complete an actual GCash
transaction. The application behavior can be tested using mocked HitPay API
responses and signed webhook payloads. Real GCash checkout requires a
production HitPay merchant account with GCash enabled and production
credentials. Never use live credentials in tests.

## Local migration

From `backend`, run `php artisan migrate` to create the `payment_attempts`
table and add payment state to orders. Cash-on-delivery orders continue to use
the existing order flow and do not require HitPay credentials.

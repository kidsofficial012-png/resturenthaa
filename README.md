# RestaurantOS — restaurant management + customer ordering

This is a phased, Supabase-connected restaurant management project. The combined Phase 1 + Phase 2 + Phase 3 ZIP includes the admin foundation, public ordering website, website editor, reservations, kitchen display, inventory, staff roles, payment integration scaffolding and analytics. Configure Supabase and deploy the required Edge Functions before using it.

## Phase 1 admin features
- React + TypeScript + Vite + Tailwind setup
- Supabase email/password sign-in and restaurant workspace
- Restaurant-scoped admin reads and writes with RLS
- Menu item creation and availability toggle
- Order list, search and status updates
- Dashboard figures calculated from database rows
- Responsive admin layout

## Phase 2 customer website features
- Public restaurant page at `/r/<restaurant-slug>` (or `/?restaurant=<restaurant-slug>`)
- Public menu grouped by category, with available items only
- Add/remove cart quantities and optional item instructions
- Customer checkout for delivery, takeaway or dine-in
- Server-side price recalculation; browser-submitted prices are never trusted
- Order creation saved into `orders`, `order_items`, `customers` and initial status history
- Reservation request form saved as `pending` for restaurant approval
- Admin can view customer orders in the existing Orders screen

## Setup
1. Create a Supabase project.
2. In Supabase **SQL Editor**, run `supabase/schema.sql`.
3. Then run `supabase/phase3.sql` to add the Phase 3 tables, branding fields, Storage bucket and role-aware policies.
4. In Supabase Authentication, configure email sign-up/confirmation.
5. Copy `.env.example` to `.env`.
6. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from Supabase Project Settings → API.
7. Install and run:
   ```bash
   npm install
   npm run dev
   ```
8. Build for deployment:
   ```bash
   npm run build
   ```

## Customer website URL
After creating a restaurant workspace, open **Settings → Public website** in the admin dashboard. The URL format is `/r/<restaurant-slug>`. Add menu items and mark them available for them to appear on the public menu.

## Netlify deployment
- Build command: `npm run build`
- Publish directory: `dist`
- Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Netlify → Site configuration → Environment variables.
- Deploy the built `dist` folder, or connect the source repository and let Netlify run the build.
- Netlify SPA redirect is configured in `netlify.toml` for `/r/<slug>` routes.

## Security notes
- Never add a Supabase `service_role` key to `.env`, browser code or Netlify's public build variables.
- RLS remains enabled on the database tables.
- Public catalog access is through a restricted `SECURITY DEFINER` function that returns restaurant identity and available menu items only.
- Public order submission is through a database RPC that checks restaurant ownership of each menu item, validates quantities and recalculates totals from database prices. Do not replace it with browser-side total insertion.
- Public reservation requests are created as `pending`; they are not confirmed automatically.
- Before a real commercial launch, have the SQL/RLS and public RPCs reviewed, add rate limiting / abuse protection (ideally via an Edge Function), and test with a separate anonymous user. This starter is not a security certification.

## Important
No Supabase credentials are included. Database connection, live order submission, and deployment cannot be verified until you configure your own Supabase project.

## Phase 3 modules

Run `supabase/phase3.sql` AFTER the original `supabase/schema.sql` to add the website editor fields, inventory, payment records, and order-status history trigger.

The admin **More tools** area contains:
- Website editor: tagline, hero copy, about text, colors, logo/cover image upload or URL, contact details, currency and preview.
- Reservation approval/rejection queue.
- Kitchen display for active tickets and status changes.
- Inventory items with quantities and low-stock thresholds.
- Staff invitations and role management (owner/manager/cashier/kitchen).
- Payment provider configuration and reporting.
- Seven-day revenue chart and order/payment summaries.

### Supabase Edge Functions

Deploy functions from the project root with the Supabase CLI:

```bash
supabase functions deploy invite-staff
supabase functions deploy create-payment --no-verify-jwt
supabase functions deploy stripe-webhook --no-verify-jwt
```

Set secrets in Supabase (never in the browser `.env`):

```bash
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
supabase secrets set STRIPE_SECRET_KEY=YOUR_STRIPE_SECRET_KEY
supabase secrets set STRIPE_WEBHOOK_SECRET=YOUR_STRIPE_WEBHOOK_SIGNING_SECRET
```

For live card payments, create a Stripe webhook endpoint pointing to `/functions/v1/stripe-webhook` and subscribe to `checkout.session.completed`. Configure the restaurant payment settings to Stripe + enabled. The Stripe account must support the chosen currency and your country/business. Test in Stripe test mode first. A public/publishable key is not a secret; never put service-role or Stripe secret keys in frontend environment variables.

Staff invitations require the owner to be signed in. The Edge Function verifies ownership and uses the service-role key server-side to invite the account and attach its role.

### Operational notes / limits

- The website editor supports image URL fields and upload to a public Supabase Storage bucket (5 MB image limit).
- Inventory supports stock counts and low-stock thresholds. It does not yet automatically deduct ingredients from recipes when an order is completed.
- Kitchen tickets subscribe to Supabase Realtime. Enable Realtime for the `orders` table in the Supabase dashboard.
- Analytics uses the latest 500 orders returned to the browser. For large production datasets, replace this with server-side date-range aggregation.
- Stripe checkout and webhook code are included, but they must be deployed, configured with secrets, tested in Stripe test mode, and reviewed before accepting real payments. A successful redirect alone is not proof of payment; the webhook updates payment status.
- Staff list displays auth user IDs because Supabase Auth user records are not exposed to the browser. An owner can invite staff through the Edge Function and update roles using the role selector.
- This code has not been connected to your Supabase project or tested with your real credentials. Run the SQL migration and deploy the Edge Functions before using these modules.

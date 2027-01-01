# Nic's Sweet Spot

The bakery website: a home page and an order page. Plain HTML, CSS and JavaScript, with nothing to install or build.

## Changing the site

The menu, pickup days, banner, headline and gallery are changed in the dashboard at `/admin/`. Edit `js/settings.js` for themes and contact details. New photos go in `images/`.

## Putting it on GitHub Pages

1. Create a public repository and upload everything in this folder, with `index.html` at the top level.
2. In the repository, open **Settings > Pages**. Under **Build and deployment**, choose **Deploy from a branch**, then `main` and `/ (root)`.
3. The site appears at `https://USERNAME.github.io/REPOSITORY/` after a minute or two.

## Connecting the domain

1. In **Settings > Pages > Custom domain**, enter the domain and save. Do this before changing DNS.
2. At the domain company, add these DNS records:

   | Type | Name | Value |
   | --- | --- | --- |
   | A | @ | 185.199.108.153 |
   | A | @ | 185.199.109.153 |
   | A | @ | 185.199.110.153 |
   | A | @ | 185.199.111.153 |
   | CNAME | www | USERNAME.github.io |

3. When GitHub shows the DNS check has passed, turn on **Enforce HTTPS**.

## Orders

With `orderFormUrl` empty, the order page opens an email to Nic with the order filled in, and the customer presses Send. To have orders sent straight from the page, create a form with a service such as Formspree and paste its address into `orderFormUrl`.

GitHub Pages can't store orders, so the page doesn't count bookings. When a day fills up, add it to `fullDates`.

## Nic's login and saved orders

The dashboard is at `/admin/`. It uses [Supabase](https://supabase.com) for the login and the database.
No payment is taken online.

To connect it:

1. Create a Supabase project and run `supabase/setup.sql` once in its SQL editor.
2. In Authentication, turn off new sign-ups. Set the site URL to `https://nicssweetspot.com/admin/`
   and add that address to the redirect URLs.
3. Invite Nic by email, then add that user's ID to the `staff` table. Only people in `staff` can see orders.
4. In `js/settings.js`, fill in `backend.url` and `backend.key` with the project URL and the
   **publishable** key. Never use a secret key there: everyone can read that file.

Totals are estimates sent by the customer's browser, so check them before confirming an order.
`admin/vendor/supabase.js` is supabase-js 2.121.0.

### Order alerts

Run `supabase/email-design.sql` first. It holds the design every email shares.

`supabase/order-alerts.sql` emails everyone in `staff` when an order arrives, through [Resend](https://resend.com).
Save the Resend API key in Supabase under Integrations > Vault with the name `resend_api_key`.
Emails come from `orders@nicssweetspot.com`, so the domain must stay verified in Resend. Its DNS records are
`resend._domainkey`, `rsend` and `send`. There is no inbox at that address.

`supabase/customer-confirmations.sql` emails the customer a copy of their order. Replies go to Nic's Gmail.
It stops after 3 emails per address or 40 in total in a day.

### Editing the menu and pickup days

Run `supabase/site-editing.sql`, `supabase/menu-treats.sql` and `supabase/website.sql`, in that order, after
`setup.sql`. Nic then changes the menu, pickup days, banner, headline and gallery in the dashboard, and
`js/live.js` loads them on the website. Uploaded photos are in the `menu-photos` Storage bucket. The same
values in `js/settings.js` are only a backup.

### Invoices

Run `supabase/invoices.sql` after `customer-confirmations.sql`. Nic creates, emails and marks invoices paid on
the Invoices page in the dashboard, and sets there how customers can pay. Nothing is paid online. Emails go out
through the same Resend account as the order emails.

Then run `supabase/invoice-drafts.sql`. It makes a draft invoice when an order is confirmed. Nic sends it.

When you change a script or stylesheet, raise the `?v=` number on it in every HTML page. Otherwise browsers
can mix old and new files for a few minutes, which can leave a page empty.

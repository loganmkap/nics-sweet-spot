# Nic's Sweet Spot

The bakery website: a home page and an order page. Plain HTML, CSS and JavaScript, with nothing to install or build.

## Changing the site

Edit `js/settings.js` for the banner, prices, sold-out items, themes, pickup days, gallery photos and contact details. New photos go in `images/`.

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

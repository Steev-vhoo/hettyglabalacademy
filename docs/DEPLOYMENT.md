# Going live: domain, hosting, payments

Everything below should be registered **in Hetty Global Academy's / Harriet's own name and email**, so she owns it outright. Mos EdTech can be added as a collaborator.

## 1. Domain ownership

1. Choose a name, e.g. `hettyglobalacademy.com` (check availability first).
2. Register it at a registrar such as Cloudflare Registrar, Namecheap or Porkbun (about USD 10–15/year for a `.com`). Turn on **auto-renew** and **WHOIS privacy**, and enable 2-step login on the registrar account.
3. Keep the registrar login with Harriet. Point DNS to the host in step 3 (the host shows the exact records to add).

## 2. Database (Neon) and file storage (Vercel Blob)

Both are added from inside the Vercel project (step 3), so they're billed and managed with the hosting. Create the Vercel project first, then:

**Neon — the database** (bookings, students, services, blog posts, messages…)
1. In the Vercel project: *Storage → Create Database* → **Neon** (Serverless Postgres) → choose the **free** plan and a region close to the Vercel functions (e.g. Washington, D.C. `iad1` / AWS `us-east-1`).
2. Connect it to the project for Production, Preview and Development. Vercel adds `DATABASE_URL` (and `DATABASE_URL_UNPOOLED`) automatically; the site reads them.
3. Nothing to install: on every deploy, Vercel runs the database migrations before building (`vercel-build` in `package.json`), so the tables are created and kept up to date.
4. Optional: turn on Neon's *preview branches* so each Vercel preview gets its own copy of the database.
5. Neon's free plan keeps a short history for point-in-time restore; for regular bookings, consider a paid plan or a monthly export (*Admin → Bookings → Export CSV*).

**Vercel Blob — uploaded files** (blog images, video covers, PDF guides on the Resources page)
1. In the Vercel project: *Storage → Create Database* → **Blob** → create a store (public access) and connect it to the project. Vercel adds `BLOB_READ_WRITE_TOKEN` automatically.
2. Redeploy. The *Upload* buttons then appear in the dashboard (blog cover image, "Upload image" in the post editor, video cover, resource file). Images up to 10 MB; documents up to 50 MB. Links (e.g. Google Drive) can still be pasted instead.
3. Files are removed from Blob when the post, video or resource using them is deleted.

## 3. Hosting

**Recommended: Vercel** (made by the Next.js team; HTTPS and global CDN included).

- Note: Vercel's free *Hobby* plan is for non-commercial use only. Since the academy takes payments, use **Vercel Pro** (about USD 20/month), or a host such as **Render** or **Railway** (Node web service, roughly USD 5–7/month), which also run this app with no code changes (`npm run build` then `npm start`).

Steps on Vercel:
1. Push this project to a GitHub repository owned by the academy.
2. vercel.com → *Add New Project* → import the repo.
3. Add Neon and Blob (step 2), then every other variable from `.env.example` under *Settings → Environment Variables* (`DATABASE_URL` and `BLOB_READ_WRITE_TOKEN` are added for you). Set `NEXT_PUBLIC_SITE_URL` to `https://yourdomain.com`, and `ADMIN_EMAIL` + `ADMIN_PASSWORD` for the admin login (step 5).
4. Deploy, then *Settings → Domains* → add the domain and follow the DNS instructions.
5. **Admin login:** the dashboard is opened at `/admin` (or `/login`) with `ADMIN_EMAIL` and the designated `ADMIN_PASSWORD` — at least 12 characters; tick *Sensitive* when adding it in Vercel. To change the password, edit `ADMIN_PASSWORD` and redeploy. Google sign-in never opens the dashboard, and the admin email can't be registered as a student account. (`npm run create-admin` can still add a separate admin with a stored password.)
6. **Check the setup:** open `https://yourdomain.com/api/health`. It lists what's connected (yes/no only, never a key) and `"version"`, the commit the live site is running; if that isn't the latest commit on `main`, the domain is serving an old deployment. Signed in as admin, the dashboard overview shows the same checklist with how to fix each item.
7. **Starter content:** in the dashboard, *Services & courses* → **Add starter services** (example prices — edit them). Or on a computer with the project, run `vercel env pull .env.local` (copies the Vercel settings, including `DATABASE_URL`), then `npm run seed` (adds starter services with **example** prices, the usual 8–9 am Ghana-time availability, and three popular @stylenurse1 TikTok videos). Services, prices and hours can also be entered by hand in the dashboard instead.

## Sign in with Google

Students can sign in with their Google account instead of a password. (The admin dashboard uses `ADMIN_EMAIL` + `ADMIN_PASSWORD` only.) The button appears once both keys below are set.

1. Go to console.cloud.google.com, signed in with the academy's Google account, and create a project (e.g. "Hetty Global Academy").
2. *APIs & Services → OAuth consent screen* (Google Auth Platform → *Branding*): user type **External**; app name "Hetty Global Academy"; support email; logo (optional); app home page `https://yourdomain.com`; privacy policy `https://yourdomain.com/privacy`; terms `https://yourdomain.com/terms`; authorised domain `yourdomain.com`. The site only asks for the basic `openid`, `email` and `profile` scopes, so no Google review is needed. Then set the app to **In production** (while it's in *Testing*, only listed test users can sign in).
3. *Credentials → Create credentials → OAuth client ID* → **Web application**. Under *Authorised redirect URIs* add:
   - `https://yourdomain.com/api/auth/google/callback`
   - `http://localhost:3000/api/auth/google/callback` (for local development)
4. Copy the client ID into `GOOGLE_CLIENT_ID` and the client secret into `GOOGLE_CLIENT_SECRET` in Vercel, then redeploy.

How it works: students can either register with an email and password, or continue with Google. The first time someone continues with Google, a student account is created with their Google name and email (Google has already verified the email, so any bookings they made earlier as a guest appear in their account). If a student account with that email already exists and its email was confirmed, Google is linked to it and the password keeps working. If the email was never confirmed, the account is replaced and is opened with Google from then on, so nobody can keep access by registering someone else's address first. Google sign-in is for students only: it is refused for the admin email and any admin account.

Note: Google only accepts the exact addresses listed in step 3, so on Vercel preview deployments (`*.vercel.app` links) the Google button won't work; use the production domain or email and password there.

## 4. Payments

### Paystack (Ghana: MTN MoMo, Telecel Cash, AirtelTigo, cards in GHS)
1. Sign up at paystack.com as a Ghana business and complete verification (business documents and a settlement bank or mobile-money account).
2. *Settings → API Keys & Webhooks*: copy the **secret key** into `PAYSTACK_SECRET_KEY`.
3. Set the **Webhook URL** to `https://yourdomain.com/api/payments/paystack/webhook`.
4. Test with the test secret key first, then switch to the live key.

### Stripe (international cards, Apple Pay and Google Pay, in CAD)
1. Sign up at stripe.com. Stripe needs a business registered in a supported country such as Canada. If Harriet operates from Canada this is straightforward; if not, use Paystack only and leave the Stripe keys empty — the site hides that option automatically.
2. *Developers → API keys*: copy the **secret key** into `STRIPE_SECRET_KEY`.
3. *Developers → Webhooks → Add endpoint*: `https://yourdomain.com/api/payments/stripe/webhook`, events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.

How it works: a paid booking holds the time slot for 30 minutes while the client pays on the provider's page. The webhook (or the return page) confirms it, checks the amount and currency, and emails both the client and Harriet. Abandoned checkouts release the slot automatically.

Prices are set per service in *Admin → Services* (GHS and/or CAD). **The seeded prices are only examples.**

## 5. Email

Confirmation and notification emails use SMTP. Any provider works: Google Workspace, Zoho Mail, or a sending service such as Resend, Postmark or Brevo (best for reliable delivery; set up SPF/DKIM on the domain as they instruct). Fill in `SMTP_*`, `MAIL_FROM` and `ADMIN_NOTIFY_EMAIL`. Without SMTP the site still works, and emails are written to the server log instead.

## 6. Launch checklist

- [ ] Domain registered in the academy's name, DNS pointing at the host, HTTPS working
- [ ] `AUTH_SECRET` set to a fresh random value (`openssl rand -base64 48`)
- [ ] Neon and Blob added in Vercel *Storage* (`DATABASE_URL` and `BLOB_READ_WRITE_TOKEN` present); a deploy has run its migrations
- [ ] Google sign-in: consent screen *In production*, redirect URI added, `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` set; tried once with a personal Google account
- [ ] `ADMIN_EMAIL` and `ADMIN_PASSWORD` (12+ characters, *Sensitive*) set, and Harriet can open /admin with them
- [ ] Real services and prices in *Admin → Services*; example services deleted or hidden
- [ ] Availability and timezone set in *Admin → Availability*
- [ ] Paystack and/or Stripe **live** keys and webhooks set; one real low-value test payment made and refunded
- [ ] Contact details correct on the live site (`/api/health` → `contact`): info@hettyglobalacademy.com, WhatsApp +1 (778) 682-6414, both Instagram accounts. They are set in `src/lib/site.ts`; old `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_WHATSAPP_NUMBER` and `NEXT_PUBLIC_INSTAGRAM_*` variables in Vercel are ignored and can be deleted
- [ ] Popular TikTok videos added in *Admin → TikTok videos*
- [ ] Privacy policy and booking terms reviewed (pages are marked *Draft*)
- [ ] Site submitted in Google Search Console with `https://yourdomain.com/sitemap.xml`

## 7. Content still needed from Harriet (`TODO(client)`)

- Logo as a transparent PNG or SVG (the current file has a cream background)
- More photos (classes, students; three portraits of Harriet are already in `public/images/`) — save them in `public/images/` and set each `src` in `src/lib/media.ts` (until then the site shows designed brand panels in those spots)
- Her story for the About page; testimonials with permission (`src/lib/content.ts` — the section stays hidden until added)
- Final prices, course dates and seat numbers
- WhatsApp number, Instagram/Facebook links
- Confirmation of the refund and rescheduling policy

The exam facts on the NCLEX and CELPIP pages (`src/lib/programs.ts`) follow the official NCSBN and CELPIP descriptions. Re-check them against the official sites linked on each page before launch.

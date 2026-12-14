# Going live: domain, hosting, payments

Everything below should be registered **in Hetty Global Academy's / Harriet's own name and email**, so she owns it outright. Mos EdTech can be added as a collaborator.

## 1. Domain ownership

1. Choose a name, e.g. `hettyglobalacademy.com` (check availability first).
2. Register it at a registrar such as Cloudflare Registrar, Namecheap or Porkbun (about USD 10–15/year for a `.com`). Turn on **auto-renew** and **WHOIS privacy**, and enable 2-step login on the registrar account.
3. Keep the registrar login with Harriet. Point DNS to the host in step 3 (the host shows the exact records to add).

## 2. Database — MongoDB Atlas from the Vercel Marketplace

The site stores its data in MongoDB. The simplest way is to add it from inside Vercel, so it's billed and managed with the hosting:

1. Create the Vercel project first (step 3 below), then in the project open *Storage* (or *Integrations → Marketplace*) → **MongoDB Atlas** → *Install*.
2. Choose the **free** plan and a region close to the Vercel functions (e.g. AWS `us-east-1` / Washington, D.C.), and connect it to this project for Production, Preview and Development.
3. Vercel adds `MONGODB_URI` to the project's environment variables automatically. Nothing else is needed: the site reads that variable.
4. Optional: to name the database (otherwise MongoDB uses a default name), edit `MONGODB_URI` and put a name such as `/hetty` before the `?` in the connection string.
5. For `npm run seed` and `npm run create-admin` on your own computer, run `vercel env pull .env.local` (Vercel CLI) to copy the variables locally.
6. The free plan has no automatic backups — upgrade when bookings become regular, or export data monthly.

(You can also create the cluster directly at mongodb.com/atlas and paste its connection string into `MONGODB_URI`; allow access from anywhere, `0.0.0.0/0`, since Vercel has no fixed IP addresses.)

## 3. Hosting

**Recommended: Vercel** (made by the Next.js team; HTTPS and global CDN included).

- Note: Vercel's free *Hobby* plan is for non-commercial use only. Since the academy takes payments, use **Vercel Pro** (about USD 20/month), or a host such as **Render** or **Railway** (Node web service, roughly USD 5–7/month), which also run this app with no code changes (`npm run build` then `npm start`).

Steps on Vercel:
1. Push this project to a GitHub repository owned by the academy.
2. vercel.com → *Add New Project* → import the repo.
3. Add every variable from `.env.example` under *Settings → Environment Variables* (`MONGODB_URI` is added by the database step). Set `NEXT_PUBLIC_SITE_URL` to `https://yourdomain.com`.
4. Deploy, then *Settings → Domains* → add the domain and follow the DNS instructions.
5. Run `npm run seed` (adds starter services, availability, and three popular @stylenurse1 TikTok videos) and `npm run create-admin` once from a computer with `.env.local` pointing at the production database.

## Sign in with Google

Students (and Harriet) can sign in with their Google account instead of a password. The button appears once both keys below are set.

1. Go to console.cloud.google.com, signed in with the academy's Google account, and create a project (e.g. "Hetty Global Academy").
2. *APIs & Services → OAuth consent screen* (Google Auth Platform → *Branding*): user type **External**; app name "Hetty Global Academy"; support email; logo (optional); app home page `https://yourdomain.com`; privacy policy `https://yourdomain.com/privacy`; terms `https://yourdomain.com/terms`; authorised domain `yourdomain.com`. The site only asks for the basic `openid`, `email` and `profile` scopes, so no Google review is needed. Then set the app to **In production** (while it's in *Testing*, only listed test users can sign in).
3. *Credentials → Create credentials → OAuth client ID* → **Web application**. Under *Authorised redirect URIs* add:
   - `https://yourdomain.com/api/auth/google/callback`
   - `http://localhost:3000/api/auth/google/callback` (for local development)
4. Copy the client ID into `GOOGLE_CLIENT_ID` and the client secret into `GOOGLE_CLIENT_SECRET` in Vercel, then redeploy.

How it works: the first time someone continues with Google, a student account is created with their Google name and email (Google has already verified the email, so any bookings they made earlier as a guest appear in their account). If an account with that email already exists, including Harriet's admin account, Google is linked to it and signs into it.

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
- [ ] MongoDB Atlas added from the Vercel Marketplace (`MONGODB_URI` present in the project)
- [ ] Google sign-in: consent screen *In production*, redirect URI added, `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` set; tried once with a personal Google account
- [ ] Admin account created; `ADMIN_PASSWORD` removed from env files afterwards
- [ ] Real services and prices in *Admin → Services*; example services deleted or hidden
- [ ] Availability and timezone set in *Admin → Availability*
- [ ] Paystack and/or Stripe **live** keys and webhooks set; one real low-value test payment made and refunded
- [ ] `NEXT_PUBLIC_WHATSAPP_NUMBER` set (WhatsApp button falls back to the contact page until then)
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

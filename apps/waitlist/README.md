# eBalangay waitlist site

Early sign-up site for Butuan City, built with the Next.js App Router. People reserve the same account they will use in the eBalangay apps at opening. Their **account is saved as soon as the SMS code is right**, before any question is asked. Leaving after that never loses the sign-up.

- **Pages**:
  - Landing: `/` (customer) and `/negosyo` (business).
  - Sign-up: `/join` (code, then details) and `/join/questions` (one question per screen).
  - Account: `/me` (number, share, edit, news, delete) and `/login` (returning visitors).
  - Legal: `/privacy` and `/terms`, both drafts for a Philippine lawyer to review.
  - Bisaya: the same pages under `/ceb`. They show only with `bisayaEnabled`, and are noindex until then.
- **How requests flow:** the browser only talks to this site. `src/app/api/[...path]/route.ts` forwards `/api/v1/waitlist/*` (plus refresh and logout) to the API. The session lives in httpOnly cookies that page scripts never see.
- **Code locations:**
  - **API:** `apps/api/src/modules/waitlist` (sign-up, details, questionnaire, account, events, report) and `apps/api/src/modules/users/deletion.ts` (account deletion).
  - **Shared rules:** `packages/shared/src/waitlist`, with the 86 barangays (PSA PSGC 3Q 2026, City of Butuan `1630400000`), the questionnaire as versioned data, and Zod schemas.
  - **Copy:** `packages/i18n/src/locales/waitlist`. English is final. Bisaya is a draft (`needsReview`). Filipino reuses English.

## Setup (local)

You need the repo's local PostgreSQL and Redis (see the root `CLAUDE.md`), with the migrations applied (`pnpm db:migrate`).

```bash
cp apps/waitlist/.env.example apps/waitlist/.env.local   # API_URL=http://localhost:4000
pnpm --filter @ebalangay/api dev                         # API on 4000; SMS_DRIVER=console prints codes
pnpm --filter @ebalangay/waitlist dev                    # site on http://localhost:3002
```

With `SMS_DRIVER=console`, the code appears in the API log (`[sms:console]`), with the number masked.

## Undecided values: `site.config.ts`

Everything not yet decided lives in `apps/waitlist/site.config.ts`. An empty or false value shows the safe fallback from the brief. `next build` prints a warning listing every empty value. **Never put a guess here: whatever is set is shown to the public as fact.**

| Key                                           | Default     | When empty or false                                       |
| --------------------------------------------- | ----------- | --------------------------------------------------------- |
| `openingDate`                                 | empty       | "We'll text you when we open."                            |
| `foundingOfferEnabled` / `foundingOfferLimit` | false / 100 | No price offer; the free-plan fallback line instead       |
| `promoPermitNumber`                           | empty       | No DTI permit line                                        |
| `openByBarangay`                              | true        | No "we open first where…" lines; citywide wording instead |
| `barangayCountMinimum`                        | 10          | Barangay counts below this are hidden on `/me`            |
| `supplierOrderingTag`                         | `"later"`   |                                                           |
| `bisayaEnabled`                               | false       | No language switch; `/ceb` pages noindex                  |
| `team`                                        | `[]`        | Team line without names                                   |
| `facebookUrl`, `contactEmail`, `legalName`    | empty       | The item is hidden                                        |
| `siteUrl`                                     | empty       | Share links use the address the site is served from       |

Still needed before launch: `siteUrl`, `contactEmail`, `legalName`, `facebookUrl`, and the opening and offer decisions.

## Environment variables

**Site** (Vercel project, `apps/waitlist`):

| Name                             | Required   | What                                                                            |
| -------------------------------- | ---------- | ------------------------------------------------------------------------------- |
| `API_URL`                        | production | The API's address, e.g. `https://api.ebalangay.ph`. Server only.                |
| `WEB_PROXY_SECRET`               | production | Same value as the API's. Lets the API trust the visitor IP this site passes on. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | production | Cloudflare Turnstile site key, Invisible mode. Public.                          |

**API** (Railway). These are the variables the waitlist needs on top of the API's usual ones:

| Name                                                                 | What                                                                                                             |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `TURNSTILE_SECRET_KEY`                                               | Turnstile secret. Required in production; the bot check fails closed.                                            |
| `SMS_DAILY_CAP`                                                      | Most code texts per day (Asia/Manila). Required in production. Sentry alerts at 80% and when the cap is reached. |
| `SMS_DRIVER=semaphore`, `SEMAPHORE_API_KEY`, `SEMAPHORE_SENDER_NAME` | Sends the code texts.                                                                                            |
| `WEB_PROXY_SECRET`                                                   | 32+ random characters, shared with the site.                                                                     |
| `OTP_PEPPER`                                                         | HMAC key for codes, refresh tokens and the IP hashes on code requests.                                           |
| `COOKIE_DOMAIN`                                                      | Optional. Leave empty unless the site and API share a parent domain.                                             |

Text messages contain no links or web addresses, because Philippine networks block those. Only the code text is sent. The opening-day text is a template in the copy (`sms.opening`), and nothing sends it yet.

## Security and privacy

- **Codes:**
  - 6 digits, stored as an HMAC, valid for 5 minutes, 5 wrong tries each.
  - At most 3 codes per number per 15 minutes, one every 60 seconds.
  - A looser limit of 20 per IP, because many phones share one mobile network address.
- **Philippine mobile numbers only:** Turnstile is checked before any code is sent, plus the daily SMS cap.
- **"Already on the list":** told only after the code is verified, so nobody can check whether a number is registered.
- **No full numbers, codes or names in logs.** No ID, address, birth date or payment details are collected. No ad pixels.
- **Separate choices:** news (`marketing`) and research contact are separate, append-only consents. Refusing either never blocks the account.
- **Answers:** stored in `survey_responses` without names or numbers. `survey_response_links` is the only tie to the person. Reports read the anonymous tables only.
- **Account deletion** (`/me`, using `users/deletion.ts`):
  - **Removed:** name, number, email, sign-ins, waitlist details and questionnaire answers.
  - **Withdrawn:** any consents still granted.
  - **Kept:** the empty user row, so finished records stay valid.
  - **Refused** for store staff, riders and people with open orders; those go through support.

## Measuring

- **Events:** the site sends anonymous funnel events to `POST /v1/waitlist/events`, from `src/lib/track.ts`.
  - The events are: `landing_viewed`, `role_switched`, `number_submitted`, `code_verified`, `details_completed`, `survey_started`, `question_answered` (question id only), `survey_skipped`, `survey_completed` and `share_tapped`.
  - A visit is a random id kept for one browser tab. It carries the first visit's `utm_source` and `utm_campaign`, never a name, number or account id.
  - `utm_*` and `?ref=` are kept from the first visit through to sign-up. Referrals are for reporting only, with no rewards and no moving up the list.
- **Report:** run it against the database in `DATABASE_URL` (`apps/api/.env` locally):

  ```bash
  pnpm waitlist:report                       # prints totals, writes waitlist-report-YYYY-MM-DD.csv here
  pnpm waitlist:report --out report.csv
  ```

  The CSV contains no names, numbers or free text, and has three sections:
  - **Funnel:** visits reaching each step, split by role, barangay and source. A visit's barangay comes from its details step, so earlier steps of visits that never got that far show "(not given)".
  - **Answers:** every option as a count and a percent of everyone who completed that questionnaire, plus how many answered the question.
  - **Checks:** computed on completed questionnaires from Butuan, with the result, the pass mark, and "not enough answers yet" below 50 business or 150 customer questionnaires. People who skipped a follow-up because they had no problem still count in the total.

## Tests

```bash
pnpm --filter @ebalangay/waitlist test            # unit: routes, phone, boat, share, tracking, offline answers
pnpm --filter @ebalangay/api test                 # API, including waitlist*.test.ts (test database)
pnpm --filter @ebalangay/waitlist build
pnpm --filter @ebalangay/waitlist test:e2e        # browser tests
```

- **Where the browser tests run:** they start their own API on the **test** database (port 4110, SMS kept in memory, no Turnstile) and this site on port 3110. They can run alongside the dev servers.
- **What they cover:**
  - customer sign-up with the full questionnaire;
  - "None of these" skipping;
  - business sign-up with skip;
  - both roles on one number;
  - wrong, expired and too many codes;
  - leaving right after the code and coming back from another phone;
  - edit, news withdrawal, the invite link, and account deletion.

## Deployment

- **Site:** Vercel, Singapore (`sin1`), project root `apps/waitlist`. Settings are in [vercel.json](vercel.json): Turbo builds the workspace packages first, and Git deploys are off.
- **API:** Railway, Singapore, with `API_MODE=waitlist` until the full system launches. That mode serves only health, auth and `/v1/waitlist`, starts no Socket.IO or queues, and skips the push, storage and admin-allowlist checks. Settings are in [../api/railway.json](../api/railway.json); set the service's config file path to `/apps/api/railway.json`.
- **Database:** Postgres with PostGIS. Before the first deploy, run the same bootstrap SQL as CI (the `ebalangay_app` role, the `extensions` schema, PostGIS and pg_trgm). The app connects as `ebalangay_app`, never as a superuser.
- **Order** ([deploy-waitlist.yml](../../.github/workflows/deploy-waitlist.yml)): after CI passes on `main`, or run by hand:
  1. `railway up` builds the API, and Railway's pre-deploy step runs `prisma migrate deploy`.
  2. The API goes live once `/v1/health` answers.
  3. `vercel build` and `vercel deploy --prebuilt --prod` publish the site.
- **GitHub settings** (environment `production`):
  - Secrets: `RAILWAY_TOKEN` (a project token), `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`.
  - Optional variable: `RAILWAY_API_SERVICE`, if the service isn't called `api`.
- **Cloudflare:**
  - DNS and WAF in front of the site.
  - Create the Turnstile widget in Invisible mode for the site's domain.
  - A rate rule on `/api/v1/waitlist/code` adds a second layer to the API's limits.
- **Before going public:**
  - fill in the `site.config.ts` values above;
  - have a lawyer review `/privacy` and `/terms`;
  - have someone fluent review the Bisaya copy before turning on `bisayaEnabled`;
  - set `SMS_DAILY_CAP` and check the Sentry alert reaches someone.

## Handover at opening

The main apps use the same `users` table, so no data migration is needed:

1. **Same number, new code.** A waitlist account (`status = waitlisted`, `created_via = waitlist`) signs in to the customer or merchant app with its number and an SMS code. Its first app sign-in moves it to `active` (`apps/api/src/modules/auth/service.ts`). Waitlist sessions open only `/v1/waitlist/*`, so nothing else was reachable before.
2. **PIN.** Waitlist accounts have no PIN or password. The apps' first-sign-in flow should ask them to set one. This flow is not built yet.
3. **Customers** (`waitlist_signups.role = customer`): ready once active. Their first name is already on the account. Their barangay is in `waitlist_profiles.barangay_code`, as a hint only, not a delivery address.
4. **Businesses** (`role = merchant_owner`): start the store application in merchant web (`/open-store`, then `/apply`), pre-filled from `waitlist_profiles.business_name` and `business_type`. The waitlist business types differ from the merchant `business_type` and are mapped at that point. The store goes through the usual merchant review. The founding merchant number is `waitlist_signups.number`.
5. **Opening-day text.** The `sms.opening` template tells people "we're now open in [barangay]", with no link. The site promises it to everyone ("We'll text you when eBalangay opens"). Before building the sender, have the product owner and the lawyer reviewing the Privacy Notice confirm two things: it may go to every reserved number in the barangay, and only news and offers need the latest `marketing` consent to be granted.
6. **Answers** stay anonymous in `survey_responses`. Keep reading them through the report, not by joining to users.

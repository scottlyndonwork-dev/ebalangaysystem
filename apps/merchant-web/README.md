# eBalangay Merchant Web

Next.js App Router dashboard at business.ebalangay.ph for store owners and staff.

- `cp .env.example .env.local`, then `pnpm --filter @ebalangay/merchant-web dev` (port 3000). The API must be running on `API_URL`.
- The browser only talks to this app. `src/app/api/[...path]/route.ts` forwards `/api/v1/*` to the API and turns the httpOnly session cookies into a Bearer token.
- `src/proxy.ts` (Next.js middleware) protects every page except `/login` and renews expired sessions.
- UI from `@ebalangay/ui-web`, strings from `@ebalangay/i18n` (namespace `merchant`), data via `@ebalangay/api-client`.
- New stores: `/open-store` creates the draft, `/apply/[storeId]/[step]` is the application. Steps count as done from what is saved (`src/lib/apply.ts`).
- `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` (Maps JavaScript API, restricted by site address) turns on the map; without it people type coordinates.
- Uploads go from the browser straight to storage. The R2 buckets need a CORS rule allowing `PUT` with `content-type` from this site. With `STORAGE_DRIVER=memory` the local API accepts them at `/dev-uploads` (lost on restart).

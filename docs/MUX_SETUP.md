# Mux video integration setup

This branch makes the course upload UI use Mux only, removes the GitHub Vault browser uploader, removes the Supabase Storage upload fallback from that flow, and enforces a maximum of **3 recorded videos per course** in the teacher UI.

## Important deployment facts

- The Mux upload endpoints currently live in `src/server/apiApp.ts` and are mounted by the Node/Express entry point `server.ts`.
- Cloudflare Pages currently runs `functions/api/[[route]].js`; that file does **not** implement `/api/mux/upload/init`, `/api/mux/upload/:id/status`, or `/api/mux/asset/:id`.
- Therefore, the Mux upload flow will return 404 on a Pages-only deployment until the Express API is deployed to a Node host and the frontend `/api/mux/*` requests are routed to it, or the Mux endpoints are ported to Cloudflare Pages Functions.
- Do not assume a successful Vite build means the Mux API is live.

## 1. Rotate the exposed Mux API token

The previous Mux API token secret was committed in source code. Treat it as compromised:
1. Revoke/delete that old API token in the Mux dashboard.
2. Create a replacement API token with only the required Video API permissions.
3. Never paste the new values into GitHub source files, chat messages, `wrangler.toml`, or any `VITE_*` variable.

## 2. Add server-side secrets

For the Node/Express runtime that executes `server.ts`, add:

- `MUX_TOKEN_ID`
- `MUX_TOKEN_SECRET`

The updated `src/server/muxService.ts` has no hard-coded fallback. It intentionally fails closed if these runtime variables are missing.

For protected playback, create a separate Mux URL Signing Key and securely store these server-side values as well:

- `MUX_SIGNING_KEY_ID`
- `MUX_SIGNING_PRIVATE_KEY`

The current branch does **not yet issue signed playback JWTs or verify a student's course subscription before issuing them**. Do not treat the current Mux playback URLs as subscription-protected until that backend work is completed. The next backend step is to change new assets to signed playback policy and add an authenticated playback-token endpoint that checks the student's active enrollment before returning a short-lived token.

## 3. Configure API routing

Choose one deployment model:

### Option A — Node/Express API host
Deploy `server.ts` to a Node-compatible host. Route `/api/mux/*` from the public site to that API host, preserving Authorization headers. Verify that `GET /api/health` and the Mux routes are reachable through the public domain.

### Option B — Cloudflare Pages Functions
Port the Mux routes from `src/server/apiApp.ts` into Cloudflare Pages Functions. Use the Web Crypto API for JWT signing and bind secrets as runtime secrets. Do not expose Mux credentials or the signing private key to browser code.

## 4. Course limits

- Maximum 3 recorded videos per course (counted across all lessons).
- The teacher UI rejects another upload/addition once the limit is reached.
- This is currently a UI-level guard; add an authoritative server/database validation before considering the limit tamper-proof.
- The requested maximum of 2 live sessions per course is not implemented by this Mux branch; live classes are a separate 100ms integration.

## 5. Storage cleanup

- The teacher upload UI no longer falls back to GitHub Vault or Supabase Storage.
- The GitHub Vault client uploader file has been removed from this branch.
- Legacy GitHub HLS server routes and helpers are intentionally retained for now because previously saved lesson URLs may still depend on them. Delete those backend routes and the old HLS service only after existing videos have been migrated and verified.
- Supabase remains the platform database for accounts, courses, and enrollments. This change does not remove Supabase Database.
- No Supabase Storage bucket was deleted from the Supabase dashboard by this code change. Verify that it contains no needed media before deleting the bucket.

## 6. Verification checklist

Before merging:
1. Revoke the old exposed Mux API token and add the replacement secrets to the actual Node API runtime.
2. Confirm the public site's `/api/mux/*` routes reach the Node API.
3. Upload one test MP4 as a teacher and verify the asset becomes ready.
4. Confirm a fourth recorded video is blocked across all lessons in one course.
5. Implement and test signed playback plus enrollment checks; verify a non-enrolled student is denied.
6. Confirm old lesson videos still play before removing the legacy GitHub HLS server code.

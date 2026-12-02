# Mux video integration setup

This branch makes the course upload UI use Mux only, removes the GitHub Vault browser uploader, removes the Supabase Storage upload fallback from that flow, and enforces a maximum of **3 recorded videos per course** in the teacher UI.

## Important deployment facts

- Mux upload/status/asset endpoints and the signed playback-token endpoint have now been added to `functions/api/[[route]].js` for Cloudflare Pages.
- The existing Express endpoints in `src/server/apiApp.ts` remain for Node deployments; the Pages frontend uses the Pages Functions routes.
- Configure the four Mux secrets in the Cloudflare Pages Production environment before testing. A successful Vite build alone does not prove Mux credentials or playback authorization are configured.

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

The Pages Function requests signed playback JWTs and checks that the playback ID is stored under the requested course before issuing a 1-hour token. Student access is checked against `platform_users.profile_data.enrolledCourseIds`. Teacher upload status and asset lookups also require the owning course context. New assets use signed playback policy. Verify this against a real enrolled and a non-enrolled test account before production use.

## 3. Configure API routing

Choose one deployment model:

### Option A — Node/Express API host
Deploy `server.ts` to a Node-compatible host. Route `/api/mux/*` from the public site to that API host, preserving Authorization headers. Verify that `GET /api/health` and the Mux routes are reachable through the public domain.

### Cloudflare Pages (implemented in this branch)
The Mux endpoints are implemented in `functions/api/[[route]].js` using the Web Crypto API for RS256 playback JWT signing. Add the four server-only secrets listed above to Cloudflare Pages → Settings → Variables and Secrets → Production. Never expose them as `VITE_*` variables.

## 4. Course limits

- Maximum 3 recorded videos per course (counted across all lessons).
- The teacher UI and the Pages upload-init endpoint both reject a fourth recorded video by counting videos across all course lessons.
- The server check reads the current course row; simultaneous uploads should still be tested because this check is not an atomic database reservation.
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
2. Confirm the public site's `/api/mux/*` routes reach the Cloudflare Pages Functions.
3. Upload one test MP4 as a teacher and verify the asset becomes ready.
4. Confirm a fourth recorded video is blocked across all lessons in one course.
5. Implement and test signed playback plus enrollment checks; verify a non-enrolled student is denied.
6. Confirm old lesson videos still play before removing the legacy GitHub HLS server code.
7. Verify each teacher can only initialize uploads and inspect upload/asset status for courses where `catalog_data.instructorId` (or the supported teacher ID field) matches their platform user ID.
8. Run the full `npm test` suite and an end-to-end upload/playback test with real test accounts.

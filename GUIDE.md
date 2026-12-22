# Night Dial artist studio

The listener and owner login are served from the same Netlify site. The Astro listener build only includes public listener media and the authenticated owner shell. Supabase Auth verifies the owner, and database RLS denies other users access to artist, production and media records.

## Hosted administration

Open Owner login from the listener header, or visit /admin/. Sign in with the owner email and password. The external /admin/reset/ route requests a setup or recovery link and accepts the new password only after a valid recovery session. Account settings support password and email changes; email changes require confirmation at both addresses and owner access follows the immutable Auth user ID. Artists is the main entry point. Each workspace contains the artist profile, Movement Studio, Production, Schedule & Publishing, and Licensing & Revenue. Choose a reference image and movement; the camera, setting, BPM and performance controls generate the saved prompt. A ready opening frame can be rendered after a provider key and explicit cost confirmation. Free fal Agent videos can be imported as eight-second MP4s.

Supabase stores the catalog, artist-specific media, movements, approvals and durable job queue. The hosted studio Edge Function authenticates the verified owner. The hosted worker separately verifies a worker credential and polls the queue through Supabase Cron. Credentials belong in encrypted Vault, not in Git, environment variables prefixed PUBLIC_, or the browser. The worker submits each paid job once and preserves its provider handle. A stalled submission must be reviewed before retrying.

The provider output is saved to a private object and checksum-verified if the remaining storage allowance and object limit permit it. Renders that exceed storage capacity retain their provider output link and can be downloaded while the link is valid. Cloud composition uses selected approved shots and a soundtrack to create short previews or longer sets. Continuous RTMP livestreams require an external managed encoder; broadcast schedules are preserved as plans until an encoder is connected.

## Build and recovery

- Run npm ci and npm run build:listener to build the public listener and authenticated owner shell. Only listener-dist is published.
- Run npm run build and the local owner server for access to local-only originals, or for offline development. Disable the local worker whenever the hosted worker owns the paid queue. Do not publish dist or private/ to a static host.
- Database migrations are under supabase/migrations. The Edge Functions are in supabase/functions. Deploy with JWT verification enabled and provision the encrypted worker token and provider settings out of band.
- The legacy pilot snapshot tools are explicitly for the original Sol Vale pilot. New artists must use the artist-specific catalog. The backup scripts write to ignored private directories. Restore archived byte parts in manifest order and verify hashes before using the original.
- Supabase tests: node test-cloud.mjs. Local integration tests: python -m unittest. Never commit service keys, account emails, private media, backup manifests, local database files, or credential files.

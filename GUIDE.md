# Night Dial owner guide

Use Windows, Python 3.13, Node 22.19+ or 24 and npm. From the repository run .\start-studio.ps1 in PowerShell. This installs the isolated dependencies on first run and builds the public site. Leave one process running. For a quick restart after setup use .\.venv\Scripts\python studio.py.

Open http://127.0.0.1:4319/admin and paste the key from private/owner-key.txt. It rotates on restart. Keep this folder under your own Windows account. This single-owner service is loopback only. Do not expose it or the project directory through a tunnel. Only listener-dist/ from npm run build:listener can go to public hosting. Never publish dist/ or the local studio. The static site features the pilot, changes in the private database do not automatically publish. Back up private/ securely while stopped. The local SQLite database and uploads are excluded from Git.

## Make an episode

1. Artists holds the persona, visual brief, language, portrait and voice ID. Upload original images, video or music in Assets. Match the private asset ID when editing the artist. Edits retain prior revisions in SQLite.
2. Production accepts an uploaded track or a paid 30-second ElevenLabs music prompt. Voice takes a permitted voice ID and a script. Both require ELEVENLABS_API_KEY in .env and typing GENERATE. Verify the current cost and usage rights before submitting. Job output appears as an asset. Reopen Production to refresh dropdowns.
3. Render combines a portrait and soundtrack plus an optional opening voice. Download and review the resulting MP4. For the rhythmic waveform pilot use produce.py. The current renderer makes individual clips. Assemble long mixes externally and upload the finished file within the size limit.
4. In Releases link a video and audio to a DJ. Record rights evidence and territory before approving. Approval is an owner attestation. Maintain your agreements separately.
5. For live encoding, put the full destination with stream key in YOUTUBE_RTMP_URL or TWITCH_RTMP_URL in .env and restart. Limit machine access because encoder process arguments include this URL. Set up the platform event separately. Production sends the approved file once at the selected local time when you type BROADCAST. Two workers share all jobs. They can run late if busy, asleep or offline. Queued jobs resume when restarted including overdue jobs. Cancel unwanted jobs before shutdown. Interrupted jobs need review. Stop cannot recall provider requests already sent.
6. Distribution tracks manual uploads, distributor submissions, delivery links and dates. No Spotify, TIDAL or TikTok API connection. For a venue use Licenses to log the counterparty, location, term, scope, fee and agreement reference. Record actual receipts separately in Income. Fees are USD and the summary subtracts refunds. No payment collection or automatic access revocation. Events and Contacts track leads and follow-ups manually.
7. Run .\.venv\Scripts\python -m unittest -v for local checks. Run .\.venv\Scripts\python verify.py to decode the pilot. Never put secrets or customer data in public/, renders/ or Git.

## Dormant Supabase integration (excluded from public hosting)

The local Astro build retains an admin prototype outside the public build. It stays disabled until the build has PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_PUBLISHABLE_KEY (sb_publishable_...). Never put a secret or service key in these variables. The cloud dashboard manages records and private files. The local Python console at /admin on port 4319 still manages its own SQLite records and production queue. Changes do not sync. The two initial catalogs share five residents and the promo. The cloud version marks Last Train as a 128-second promo. The 3600-second approval rule uses the entered duration, not media analysis.

Provision only in an empty dedicated Night Dial project. Apply supabase/migrations/202612200001_studio.sql once. Add the approved lowercase email to night_private.owner using the SQL editor, outside source control. Create that same verified email account in Supabase Auth and disable public signup. The login flow sends a magic link only for an existing account. Configure the production site URL and exact /admin/ redirect under Auth URL configuration. The sign-in screen never creates users. Set the two public build variables and rebuild. Check delivery settings before production use.

Test as the designated owner and a different account. Confirm only the owner sees records, can save edits and can list and download private files. Run Supabase security advisors before launch. The bucket has a 49 MB client upload limit for short assets. Full-length master delivery and hosted production jobs remain separate work.

Run node test-cloud.mjs for an isolated PostgreSQL migration and authorization regression test. The fixtures simulate auth and storage schemas. This test never connects to a hosted Supabase project.

## Owner rehearsal and take review

Use the local /admin login, then /studio/ for blocking and /take for the private test. The browser-only draft prototype is excluded from the listener build. No owner credentials or private renders are copied to Netlify. Do not run a static server over the local build.

The take page can import an 8-second MP4 for local soundtrack replacement. It can optionally order a single paid 1080p image-to-video take via the fal queue when FAL_KEY is configured locally in .env. The reference URL points to the public Sol portrait. Verify current pricing before ordering. The request marker prevents repeat charges and requires manual review of the provider queue after uncertain failures. Check take retrieves a completed job and adds the 32–40 second excerpt of After Hours. Review frames and hand contact before any wider production.

Run .\.venv\Scripts\python session.py to regenerate the one-hour After Hours soundtrack before building. The 12 sections use 150 bars each at 120 BPM. The first audio master is tracked in Git. No external samples or paid generation are involved.

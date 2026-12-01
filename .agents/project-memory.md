# VaceUp Project Memory

## 2026-12-01 — Auth redesign approved for deployment

**Decision**
- The user approved pushing the reviewed adult sign-in and stepped sign-up redesign to GitHub for Cloudflare deployment.

**Changed**
- Prepared the approved frontend source changes for `master`. The Cloudflare workflow builds from source with the live API URL.

**Open**
- Confirm the deployment and production pages after the GitHub workflow runs.

## 2026-12-01 — Stepped sign-up and local approval preview

**Decision**
- Break adult sign-up into short animated steps, reveal the next field as the current input becomes valid, and let the background photos show through both glass forms.
- Keep the changes local until the user approves a GitHub push for Cloudflare deployment.

**Changed**
- Added three sign-up steps with progress, Back and Continue, preserved entries, reduced-motion support, and field-specific error recovery.
- Made the shared auth card more translucent and served the local export at `http://127.0.0.1:41840` with simulated account responses.
- Export, browser flow, responsive, contrast, and accessibility checks passed for the auth pages.

**Open**
- User approval is required before pushing. The local preview uses mock responses. The repository-wide design report returned 4/37, with failures including missing sample fixtures.

## 2026-12-01 — Photo backgrounds for web authentication

**Decision**
- Use full-page photos with a dark overlay behind the glass sign-in and sign-up forms in place of the neon gradient.

**Changed**
- Both routes use existing academy imagery, with a group workspace photo on desktop and a portrait of a learner on smaller screens.
- Production export and auth-page responsive, focus, accessibility, contrast, and image-fallback checks passed.

**Open**
- The photo update is local. The repository-wide report returned 5/37, with failures including missing example fixtures.

## 2026-12-01 — Responsive web sign-in and sign-up

**Decision**
- Give the adult web app's login and registration a shared glass treatment with responsive fields, clear feedback and short motion that respects reduced-motion preferences.

**Changed**
- Rebuilt `/login/` and `/register/` with a shared auth shell, accessible password controls, native autofill, inline validation and loading feedback. Kept the existing auth API and verification flow.
- Removed the disconnected Remember me control and inactive Google/GitHub sign-up buttons.
- Production export, browser interaction tests with mocked responses, page accessibility scans, contrast states, and narrow-width checks passed.

**Open**
- The changes are local. The repository-wide accuracy report returned 4/37 because of missing sample fixtures and existing Windows script issues. Auth-page checks ran separately.

## 2026-12-01 — Portal-first mobile bundle verified in CI

**Decision**
- The mobile package's first screen is the authentication portal, with the public web landing page kept outside the app flow.

**Changed**
- GitHub Actions run 12 completed successfully for commit `ea10a01`; the updated static bundle and Android project passed export, sync, versioning and Gradle packaging.
- Local signed artifacts remain in `mobile-capacitor/releases/1.2.0/`; the GitHub prerelease is the default unsigned/debug CI output until signing secrets are configured.

**Open**
- Preserve the upload keystore for every future signed update. Configure GitHub signing secrets if the Play Console bundle should be produced by CI.

## 2026-12-01 — Portal-only mobile entry and locally signed Android artifacts

**Decision**
- The adult mobile app must open at sign-in and stay focused on student, tutor, staff and administrator portals; the public landing page is not the app entry.
- Signed APK/AAB files and their signing materials stay in a dedicated repository release folder, not in Downloads.

**Changed**
- Added a mobile portal flag, an HTML fallback redirect to `/login/?mobile=1`, auth-only chrome, trailing-slash sign-in links, and portal-safe workspace branding.
- Added idempotent Android signing configuration and version 1.2.0 / version code 5.
- Generated and verified signed APK/AAB files under `mobile-capacitor/releases/1.2.0/`; moved older mobile artifacts out of Downloads into the local release archive.

**Open**
- The local upload keystore must be preserved for future updates. GitHub Actions remains unsigned until its signing secrets are configured.

## 2026-12-01 — Web-wrapper Android workflow verified on GitHub

**Decision**
- Treat the Capacitor web-wrapper pipeline as the production Android packaging path for the adult app.

**Changed**
- GitHub Actions run 11 completed successfully after the setup-java cache fix; it built and uploaded both Android artifacts and published prerelease `mobile-web-v11`.
- The release contains `app-debug.apk` and `app-release.aab`; the local copies remain in `C:\Users\USER\Downloads` with the descriptive `VaceUp-Mobile-Web-1.1.0-*` names.

**Open**
- The AAB is still unsigned for Play Console. Configure a production upload keystore and signing secrets before store submission.

## 2026-12-01 — Static web-wrapper artifacts copied and CI cache fixed

**Decision**
- Keep the adult mobile app as the exact responsive web frontend in a Capacitor Android wrapper; the web bundle is the source of truth for the UI.

**Changed**
- Copied the locally verified debug APK and release AAB into `C:\Users\USER\Downloads` as `VaceUp-Mobile-Web-1.1.0-debug.apk` and `VaceUp-Mobile-Web-1.1.0-release.aab`.
- Removed the Gradle cache option from `.github/workflows/mobile-android.yml` because the Android project is generated later by Capacitor; this fixes the workflow's setup-java failure on the first web-wrapper run.
- Remote `master` contains the web-wrapper commit; the rerun is expected from the workflow-fix commit.

**Open**
- Confirm the workflow-fix run completes. The local debug APK is installable and v2-signed; the local release AAB is unsigned until a production upload keystore is configured.

## 2026-12-01 — Mobile packaging switched to the static web frontend

**Decision**
- The adult Android app is the exact responsive web frontend inside a Capacitor WebView; Expo/React Native is no longer the production packaging path.
- The bundled web origin is `vaceup.ng` so existing backend CORS allows the frontend's calls to `https://api.vaceup.ng`.
- Use the adult VaceUp logo for the launcher icon and splash assets.

**Changed**
- Added `mobile-capacitor/`: static Next.js export preparation, root-to-login mobile entry redirect, Capacitor Android configuration, logo asset generation, and release documentation.
- Replaced `.github/workflows/mobile-android.yml` with the web export, Capacitor native project generation, icon generation and Gradle APK/AAB workflow.
- Marked the old Expo `mobile/` package as reference-only.
- Local verification: frontend static export passed; API responded with `access-control-allow-origin: https://vaceup.ng`; Capacitor sync passed; Gradle `assembleDebug bundleRelease` passed; the debug APK signature verified; the release AAB is currently unsigned.

**Open**
- Configure a production Android upload keystore in CI before uploading the release AAB to Google Play Console. No Android emulator was attached for an on-device smoke test.

## 2026-12-01 — Adult mobile release artifacts downloaded

**Decision**
- The completed adult mobile release is the Android `1.0.2` build from GitHub release `mobile-v9`.

**Changed**
- Downloaded the published APK and AAB into `C:\Users\USER\Downloads` as `VaceUp-Mobile-1.0.2.apk` and `VaceUp-Mobile-1.0.2.aab`.
- Verified the local files match the published byte sizes: APK 103,159,680 bytes and AAB 74,773,617 bytes.

**Open**
- Install and smoke-test the APK on an Android device; upload the AAB to Google Play Console when ready.

## 2026-11-30 — Adult mobile release starts at sign-in and packages APK plus AAB

**Decision**
- The adult VaceUp mobile app opens at sign-in; it has no public website landing page and does not include the Kids Academy experience.
- Every Android release must provide both an installable APK for device testing and an AAB for Google Play Console.

**Changed**
- `mobile/src/app/index.tsx` now redirects the launcher to `/login`; the existing auth guard still forwards valid sessions to the workspace.
- `mobile/app.json` now uses version `1.0.2` and Android version code `3`.
- `.github/workflows/mobile-android.yml` now uses Node 22 and builds, uploads and releases both APK and AAB files.
- `mobile/README.md` documents the adult-only scope, sign-in entry and both Android artifacts.
- Verification: typecheck passed, 8 Jest tests passed, Android Metro bundle export passed, Expo config parsed, workflow YAML parsed, and the no-emoji scan passed. Direct ESLint reported existing hook-rule errors in unrelated screens.

**Open**
- Wait for the pushed GitHub Actions run to finish, then download and device-test the APK and upload the AAB to Play Console when store credentials are available.

## 2026-11-29 — Straep Day 2 discovery reel

**Decision**
- Build the social reel around the difficulty of getting discovered and use populated, real Straep screens for the demonstration. Feature the Discover Brands page and keep empty marketplace states out of the video.

**Changed**
- Created the editable vertical Remotion reel and cover under `artifacts/straep-day-2`, with animated workshop stills, Nigerian English narration, timed captions, and the live brand directory, an Inksavvy post, and its brand page.
- Verified the Discover Brands shot in Studio and confirmed playback advanced without a preview error.

**Open**
- The live market had no published product listings during capture, so the reel shows an existing brand post. A product-listing shot can be added once one is published.

## 2026-11-27 — Kids admissions added to the shared admin dashboard

**Decision**
- Administrators review Kids parent requests in the existing dashboard, while approval creates only a Kids enrollment and never an adult application or adult course access.

**Changed**
- Added Kids admissions stats, list/search/filter endpoint and approve, review, decline and withdraw actions under `/api/v1/admin/dashboard/kids/`.
- Added the responsive `Kids Admissions` dashboard section with request details, status filters and an approval flow that creates the separate Kids enrollment.
- Added regression coverage for the admin review-to-enrollment path; the combined Kids, admin and account suite now passes 48 tests.

**Open**
- Add tutor-managed Kids class schedules, recordings, stage feedback and certificates to the shared dashboard and Kids portal.

## 2026-11-27 — Kids Academy portal foundation implemented

**Decision**
- Keep the parent-first Kids identity: a verified parent owns learner profiles, admissions and the learning journey; Kids-only accounts do not use the adult login or dashboard.
- Keep the Kids site and API on the shared deployment and database, but use a dedicated `/api/v1/kids/` namespace and opaque `kids_` sessions for the separate portal boundary.

**Changed**
- Added the `academy_scope` account boundary, Kids verification email routing, Kids parent and learner records, admissions, enrollments, stage progress, class sessions, certificates and admin registrations.
- Added Kids registration, email verification, parent login/logout, programme catalogue, learner, admission and parent-portal API routes with ownership checks.
- Replaced Kids frontend adult-site links with internal register, login, programme, parent portal and privacy routes; the Cloudflare build now targets the Kids API directly.
- Added the first parent portal flow for learner creation, programme selection, admission submission, admission status and enrollment progress.
- Verification: Kids frontend typecheck and production export passed; backend check, compileall, migration check and 40 targeted account/Kids tests passed. The existing storage configuration warnings remain environment-specific.

**Open**
- Add custom admin-dashboard screens/actions for Kids admissions and enrollments, then expose tutor-managed Kids class schedules, recordings, stage feedback and certificates through the Kids portal.
- Add payment handling, parent notifications and an optional restricted learner login/PIN after the parent flow is reviewed in production.
- Deploy the two migrations (`accounts.0006_user_academy_scope` and `kidsacademy.0001_initial`) and set `KIDS_FRONTEND_BASE_URL` in the live backend environment before enabling registrations.

## 2026-11-26 — Kids Academy becomes a standalone product domain

**Decision**
- Kids Academy must not send learners or parents to the adult website for registration, authentication, learning or completion; it will have its own portal and lifecycle while remaining in the same Django project, database environment and admin operation.
- Adult Academy and Kids Academy share infrastructure and staff administration, but their learner data, permissions, API routes, authentication context and learning workflows remain explicitly separated.

**Changed**
- Audited the current boundary: the kids frontend still points course cards and the parent portal at adult-site routes, while the backend currently exposes one shared adult `User`/application/enrollment flow.
- Prepared the proposed separation around a Kids API namespace, parent/learner profiles, kids admissions and enrollments, stage progress, classes, recordings, certificates and admin filters without changing adult records.

**Open**
- Confirm the parent-first identity model before migrations: a verified parent owns the account and child profiles; older learners may receive a restricted learner login or PIN without becoming adult-academy students.

## 2026-11-26 — Kids Academy branding asset

**Decision**
- Use the supplied VaceUp Kids Tech Academy logo (`IMG-20260708-WA0000.jpg`) for the independent kids site and the main-site Kids Academy promotion.

**Changed**
- Copied the logo into both frontend public folders and replaced the kids navbar, footer and shared logo component mark; the main homepage Kids Academy section now uses the supplied asset.
- Verified the local Kids Academy browser preview shows the logo in the header and footer, with the kids build and typecheck still passing.

**Open**
- After the next deployment, confirm the logo is served from `kids.vaceup.ng/IMG-20260708-WA0000.jpg` and that the Cloudflare cache has the new asset.

## 2026-11-25 — Rename public cohorts experience to admissions

**Decision**
- The owner wants the public-facing academy entry point and its registration language called Admissions rather than Cohorts; existing compatibility URLs may remain available.

**Changed**
- `/admissions/` is the canonical public route; header, footer, page copy, card actions, registration emails and admin registration labels now use Admissions terminology.
- Dynamic intake titles are normalized for the public page so titles containing “cohort” display as “admission” without changing internal database/API names.
- Pushed commit `72d7e08` to `origin/master`.

**Open**
- Trigger the Cloudflare frontend deployment from the latest `master` commit and confirm the production cache serves `/admissions/`.

## 2026-11-25 — Public cohort calendar and registration lifecycle

**Decision**
- The public website presents the year's active cohorts. Visitors choose a course inside a cohort, register interest without an account, and choose pay now or pay later.
- Cohort registrations are tracked separately from enrollments; paid registrations are confirmed only after verified payment, while opted-in interest leads receive periodic reminders and paid learners receive one reminder for each class day.

**Changed**
- Added `CohortRegistration`, public cohort registration and admin registration endpoints, payment-to-registration synchronization, and the `send_intake_reminders` management command.
- The public-facing name is Admissions and the canonical page is `/admissions/`; `/cohorts/` and `/intakes/` remain compatibility aliases while the backend keeps its internal intake terminology.
- Rebuilt the public admissions page as a cohort-to-course registration flow with waitlist handling, a shared accessible cohort dialog, checkout intake context, branded registration/reminder emails, admin registration visibility/export, and header/footer navigation.
- Verification: backend checks, 10 intake tests on SQLite, frontend typecheck and production build completed; existing storage configuration warnings remain environment-specific.

**Open**
- Deploy migration `0013_cohortregistration` before enabling public registrations. Configure a daily cPanel cron for `python manage.py send_intake_reminders` and verify production email and Paystack callback behavior.

## 2026-11-25 — Academy intake, capacity, delivery and installment requirements implemented

**Decision**
- Course modules now explicitly choose Google Meet or VaceUp Live Room; only the selected learner-facing link is exposed to entitled learners. Live Room join links are configured per module in course content.
- 2027 academy intakes expose course-by-course capacity (30 by default), remaining places and waitlist state. A waitlist request never creates payment or enrollment; it stores the learner's name, email, phone, preferred course and intake and can be exported or reminded by an administrator.
- Installment terms are stored on courses. The seeded academy pricing is Excel NGN 30,000 full payment; Virtual Assistance and Graphic Design NGN 36,000 + NGN 24,000; Data Analysis and UI/UX NGN 42,000 + NGN 28,000; Web Development NGN 48,000 + NGN 32,000. Verified payments are the source of paid and outstanding totals.
- Capacity is enforced inside the transaction that grants enrollment, separately per course and intake. Course content and live-class access are paused after the configured final-month deadline when an installment balance remains.

**Changed**
- Backend models, serializers, services and migrations add module delivery, intake capacity/waitlist, course payment terms, intake-aware applications/enrollments/payments, installment checkout amounts, student/admin balance reporting, and public waitlist email confirmation.
- Frontend adds `/intakes`, intake selection during applications, payment-term copy and first/final installment checkout, learner payment status, admin capacity/waitlist controls, and the module delivery selector.
- Verification: `python manage.py check`, `python -m compileall -q apps`, `python manage.py makemigrations --check --dry-run`, targeted SQLite-backed Django tests (41 existing intake/course/live-class tests and 14 admin tests), `npm run typecheck`, and `npm run build` all completed successfully. The repository-wide accuracy report remains the pre-existing 5/37 objective-gate result because its sample harness directories are absent.

**Open**
- Run the new migrations in the deployed MySQL database before using the intake, installment, or Live Room fields in production.
- Configure and verify the production Paystack callback/webhook for installment number 1 and 2, and confirm the production email backend accepts waitlist confirmations/reminders.
- Browser-level rendered-pixel inspection of the new `/intakes` page and module editor remains pending; the production build and TypeScript gate are green.

Durable log of product decisions and mid-code changes. Newest first. Every agent reads this file at session start and appends a dated entry before finishing (see `.agents/skills/project-memory/SKILL.md`). Never delete entries; record reversals as new entries.

## 2026-11-20 — Mobile v1 verified: emulator runs the CI-built APK; releases automated

**Decision**
- The Android APK ships via GitHub Actions (`.github/workflows/mobile-android.yml`): every push touching `mobile/` runs npm ci, expo prebuild, gradle assembleRelease on Linux, and attaches the APK to a rolling prerelease (mobile-v1, v2, ...). Downloadable without auth — e.g. https://github.com/VaceUp/vaceup.ng-site/releases/download/mobile-v4/app-release.apk
- Local Windows builds are NOT viable for this repo and were abandoned: ninja ignores Windows long paths (no manifest flag; registry LongPathsEnabled=1 was set but does not apply to ninja) and codegen object paths exceed MAX_PATH even from `C:\m`. Always build via CI or EAS.
- The mobile release APK talks to the same production backend as the website (`expo.extra.apiBaseUrl` = https://api.vaceup.ng/api/v1).

**Changed**
- `mobile/src/app/index.tsx` — launcher route redirects into the tab flow (the "Unmatched Route" screen on launch was a missing index).
- `mobile/.gitignore` — built APKs ignored.

**Open**
- 2026-11-20/21 verification: the CI-built release APK (mobile-v7) installs and runs on the Android emulator; tapped through Home/Alerts/Profile signed-out with no crashes. Tab bar intentionally shows 3 tabs for a signed-out session (role-aware: students see Courses/Learn after sign-in, tutors see Grade/Students). The user's reported "crash on navigation from profile" did not reproduce on the emulator after the tab/session fixes — if it recurs on a real device, the root ErrorBoundary now shows the exact error text to report.
- Rendered-pixel pass over the remaining mobile screens (tabs after sign-in) still pending — needs a real learner account on the production backend or a local backend for the emulator.
- iOS builds need EAS + Apple Developer access.

## 2026-11-18 — Production 500 root cause found: foreign zip corrupted the backend folder

**Decision**
- The user extracted another application's zip into the VaceUp backend folder on the server, which is the actual cause of the persistent 500s (both apps stopped working). Recovery is a clean-slate restore, not a delta overlay — deltas cannot remove foreign files.
- Recovery artifact: `vaceup-backend-2026-11-18-full.zip` (415 files, complete source tree, live `.env` excluded, `.env.production` included as reference; sha256 8bbdfe023a8b0ef7c42570c55db0e36371127acef28371b17680dc488ea3ab11). Runbook: `RECOVERY-RUNBOOK-2026-11-18.md` (backup first, inspect `.env` for VaceUp markers, empty folder, extract full zip, restore `.env`, pip install, migrate, check, challenge_email_selftest, restart).
- Mobile build paused per user while the server is recovered; the Android Gradle build had also hit a 78-minute Maven Central download stall (react-android AAR) and needs one more retry after resume — EAS builds sidestep the local network issue entirely.

**Open**
- User to run the recovery on cPanel and report: whether the server `.env` still held VaceUp values (if not, rebuild from `.env.production` + their secrets), and whether the frontend folder was also overwritten (frontend redeploys from the GitHub pipeline).
- Android emulator verification resumes after the recovery (install APK, launch, screenshot).
- The earlier cross-device 500 diagnosis (error.tsx boundaries) stays deployed as a safety net but was not the root cause.

## 2026-11-18 — Mobile app started (React Native/Expo, Android + iOS)

**Decision**
- The mobile app is Expo (TypeScript) + expo-router in `mobile/` — one codebase for Android and iOS, EAS cloud builds for the stores, tokens in expo-secure-store, push via expo-notifications (token captured on Home; backend storage endpoint ships with the notifications milestone).
- v1 scope mirrors the web contract: auth (login/register/verify-then-sign-in), home dashboard stats, course catalog + detail + enroll, lesson screen with mark-complete and video links, notifications inbox, profile, and the challenge portal via email + access code (same guest identity as web).
- Deferred by design: in-app assessments/quizzes, messaging, Paystack checkout (paid courses open the website for now), tutor tools.
- API base URL lives in app.json `expo.extra.apiBaseUrl`; `EXPO_PUBLIC_API_URL` overrides for local development.

**Changed**
- `mobile/` — Expo SDK 58 app: lib/api.ts (JWT pair, silent refresh, same error flattening), lib/storage.ts (secure store), state/auth.ts (zustand), constants/theme.ts (navy/gold tokens), components/ui.tsx kit, screens for all routes above, __tests__/api.test.ts (8 tests), jest.config.js, README with EAS build steps.

**Open**
- Android emulator verification pending: first Gradle build failed on a 78-minute Maven Central download stall of react-android AAR; a retry is running. EAS build sidesteps this entirely if the local network keeps stalling.
- iOS builds require Apple Developer access (EAS), not runnable from this Windows machine.
- Rendered-pixel inspection of the marketing composer with segments not yet done.
- User wants to "discuss some more beautiful stuff" — pending design session.

## 2026-11-18 — Challenge lifecycle: access codes, marketing segments, admin actions, SEO

**Decision**
- Challenge portal access must NOT require an email round-trip and must NOT expire daily, but there is still no permanent portal: session tokens now live until two weeks after results publication, and every registrant gets a hashed six-digit access code (shown once on the confirmation screen and in the brief email) that reopens the portal with just email + code on any device. The browser keeps the session in localStorage.
- Registration is also an email-collection funnel: a marketing opt-in checkbox gates the new campaign segments. Challenge participants (opted-in, verified, not disqualified) and challenge-participants-who-became-students are selectable audiences by round and category in the marketing composer; a campaign flag excludes registered participants from general prospect mailings (stop/start lifecycle). Participants who pay move to the student segment automatically.
- Learner lifecycle emails: congratulations on course completion; weekly-cron progress reminders for stalled learners (14-day throttle per learner).
- Admins get a per-row Disqualify (reason required, participant is emailed, sessions killed immediately) and a hard permanent Delete (typed DELETE confirm; cascades everything and best-effort deletes storage objects; refuses when audited score corrections exist).
- Challenges and events must be searchable: /challenge/ is now indexable with real metadata, sitemap.xml + robots.txt are generated, and Event JSON-LD (dates, free offer, online attendance) is injected for the round and public events.
- The opaque "500" on other devices gets a readable error boundary (app/error.tsx + global-error.tsx) showing the real error text and a reference — ask the user for that text next time a device fails.

**Changed**
- challenges: auth.py (round-scoped sessions, access code issue/verify), views.py (AccessCodeView, AdminRegistrationActionView, access code in register/access flows), urls.py, emails.py (brief PDF link + access code + disqualification notice), jobs.py (disqualification_email kind), models + migrations 0003-0004, management/commands/challenge_email_selftest.py.
- marketing: models/serializers/services (challenge segment audiences, guest recipients with nullable user + per-email uniqueness, suppression respected, delivery-time re-check), migration 0003.
- enrollment: emails.py (congratulations + reminder), models + migration (last_progress_reminder_at), management command send_progress_reminders.
- frontend: confirmation shows the access code; access form takes the code; ChallengesManager has Disqualify/Reinstate/Delete per row; MarketingManager has challenge segments; lib/seo.tsx + app/sitemap.ts + app/robots.ts + app/error.tsx + app/global-error.tsx; JSON-LD in the challenge and events pages.

**Open**
- 2026-11-19: briefs are now correctable while a round runs (text, deliverables, email instructions, material file up to 20 MB as XLSX/CSV/ZIP/PDF); the rubric and identity stay locked. The Data Analysis dataset reaches participants via the brief email link AND the portal download (`brief_download_url`); existing registrants re-request their access email to receive updated materials. Delta zip `vaceup-backend-2026-11-19-editable-briefs.zip` delivered (no migration).
- The cross-device 500 needs the real error text from error.tsx once deployed — record it here when the user reports it.
- Ops checklist for email: process_challenges cron every minute (brief emails), process_marketing_queue cron (campaigns), send_progress_reminders cron (weekly), marketing_sending_enabled ON in Platform Settings, challenge_email_selftest before assuming non-delivery.
- Rendered-pixel inspection of the marketing composer with segments not yet done.
- User wants to "discuss some more beautiful stuff" — pending design session.

## 2026-11-16 — November round opens with AI grading enabled

**Decision**
- The user set `CHALLENGE_ASSESSMENT_CALIBRATED=true` and registration for the November round now opens — they chose the AI-graded path over manual grading (operator attestation made without the representative assessment review; their call, recorded here so every agent knows this round is machine-graded).

## 2026-11-15 — Challenge round: setup leniency, AI optional, centered dialogs, rebuilt public page

**Decision**
- Challenge setup is NOT compulsory while drafting: an administrator saves partial briefs, rubrics and deliverables freely; completeness is enforced only by the readiness check at "Open registration" (the user: "one can not choose a few or just one course — i want that changed").
- AI-assisted grading is OPTIONAL. The Groq provider + calibration readiness gate applies only when `CHALLENGE_AI_ENABLED=true`. With it off, rounds open normally and are graded manually through audited admin corrections.
- Challenge admin dialogs (round editor, category editor, corrections, freeze/publish confirmations) are CENTERED pop-ups over the page, not side drawers.
- Public challenge experience should feel free and airy: stepped guest flow and a tabbed participant portal, not one packed page ("something more engaging and free even if it needs to be paged").
- The challenge spec source of truth is the user's `Updates.docx` (monthly challenge system; five categories; category-specific brief emails; evidence-based AI-assisted scoring 30/25/20/15/10; admin dashboard; results retained until announcement day).

**Changed**
- `backend/apps/challenges/serializers.py` — added `validate_rubric_draft` (shape-only) used while a round is a draft; strict 100-point rubric still required at readiness; requirements cap relaxed to 100 items / 4000 chars; AI readiness errors only when `CHALLENGE_AI_ENABLED`.
- `backend/apps/challenges/assessment.py` — `freeze_round` cancels `awaiting_configuration` jobs as `manual_grading` when AI is disabled so manually graded rounds can freeze.
- `frontend/src/components/Dashboard/admin/AdminUI.tsx` + `admin.module.css` — Drawer gained `variant="modal"` (centered native dialog); `ChallengesManager.tsx` uses it for all four dialogs and no longer hard-blocks saving a partial rubric while the round is a draft.
- `frontend/src/lib/api.ts`, `api-errors.ts`, `challenge-api.ts` — non-JSON error bodies now surface a readable snippet (tag-stripped, 220 chars) instead of the bare "error 400" message; DRF field messages joined with " · ".
- `frontend/src/components/challenges/ChallengeExperience.tsx` + `challenge.module.css` — rebuilt: numbered stepper, three guest steps (intro / tracks / join) and a tabbed portal (Overview / Your project / Engagement / Results).
- Verification 2026-11-15: 8/8 functional checks passed against in-memory sqlite (draft partial rubric saves; AI gate off when `CHALLENGE_AI_ENABLED=false`, on when true; published rubric stays locked; freeze retires waiting jobs and manual overrides freeze + rank); `npx tsc --noEmit` clean; `next build` static export clean. Rendered pixels not yet visually inspected.

**Open**
- The "Edit Data Analysis" HTTP 400 was never root-caused (the old UI hid the server body). Retry the category save after the error-surfacing change and record the real cause here.
- Rendered pixels of the rebuilt challenge page not yet visually inspected in a browser.
- Operational watchlist now that the round runs AI-graded: `process_challenges` cron every minute (it also delivers registration brief emails), Groq daily token budget (180k default), early sanity check of AI scores against real submissions, and freeze requires every submitted entry scored via correction or disqualified.
- User wants to "discuss some more beautiful stuff" after this round lands — next design session.

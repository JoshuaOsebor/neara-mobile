# Neara mobile: full audit

Branch: `upgrade-sdk-58` (Expo SDK 54 → 58). Covers the app (`app/`, `components/`, `services/`) and the backend (`prototype/backend/`).

Every item below says where the problem was, what was wrong, and what happened to it:

- **Fixed**: changed in code and committed on this branch.
- **Open**: needs a decision or an action from the owner.
- **Verified OK**: checked and found already correct.

> **What is live:** the backend fixes are running on Render. The features under "Added after the audit" went live with commit `0fbfb52` on 22 December 2026 (the live database gained the `stores.opening_hours` column and the `user_blocks` and `chat_reports` tables). From now on, every change is deployed as soon as it is done and checked.

---

## Critical

| # | Where | What was wrong | Status |
|---|---|---|---|
| C1 | `INFRASTRUCTURE_INVENTORY.md` (commit `8e203fc`, public on GitHub) | A real Cloudinary API key and secret are in the public git history. Anyone could upload to or delete from the image account. | **Open.** The key must be revoked in Cloudinary and a new one set on Render. Rewriting git history is the owner's call. |
| C2 | `prototype/backend/seed.js`, seed data | 20 seeded store-owner accounts (`@lagos.neara.test`) all share a password that is published in this public repo. Anyone can log in as those stores and edit them. | **Open.** Decide whether to give them random passwords or delete them. |
| C3 | `services/socket-server.js` | Live chat privacy leak. Every customer who had chatted with a store joined that store's room, so they received **every other customer's private messages** to that store in real time. | **Fixed.** Only the store's owner joins the store room. The socket also re-checks that the login is still valid. Tested: another customer receives nothing. |
| C4 | `routes/upload.routes.js` | Image upload had no login check. Anyone on the internet could upload files to the Cloudinary account. | **Fixed.** Login is required, uploads are limited to 60 per 10 minutes per user, and each user's files go in their own folder. The app now sends the login token with uploads (`app/store/edit.tsx`, `app/store/products/add.tsx`); without that, photo uploads would have broken. |
| C5 | `routes/stores.js` `POST /stores`, `routes/auth.js` `POST /auth/register-owner` | Two ways to create an **active store for a month without paying**. The second one needed no login at all, and an earlier version of this audit missed it. | **Fixed.** Direct creation is admin only and `register-owner` is switched off (410). Owners get a store through payment. |
| C6 | `routes/payments.js` (both "start checkout" routes) | **Double charging was possible.** Every tap on Pay created a brand-new Paystack checkout. Someone who paid, closed the browser and tapped again could pay twice. Several fast taps could open several checkouts. | **Fixed.** Before creating a checkout, the server checks the user's unfinished checkouts from the last 30 minutes with Paystack. If one was paid, it is confirmed instead (Pro switches on, or the store is confirmed). If one is unpaid, the **same** link is reused. Requests from the same user are handled one at a time. Tested: 5 simultaneous taps create 1 checkout, and an already-paid checkout is never charged again. |
| C7 | `routes/payments.js` store activation | If Paystack's webhook confirmed a **new** owner's payment before the app did, the payment was marked paid but **no store was ever created**. The owner paid and got nothing. | **Fixed.** The store is created by whichever confirms first (webhook or app), never twice. The setup screen is shown until the store has an address. Tested. |
| C8 | `routes/payments.js` webhook | The webhook checked signatures against `PAYSTACK_WEBHOOK_SECRET`, but Paystack signs with the **secret key**. If that variable isn't set on Render, every webhook was rejected and payments only completed when the app confirmed them. | **Fixed.** It falls back to `PAYSTACK_SECRET_KEY`. Tested: forged signatures are rejected, real ones accepted, and duplicates are ignored. |
| C9 | `services/mobile-session.ts` | The login token was also saved in plain, unencrypted storage on the phone. | **Fixed.** It is stored only in the iOS Keychain (SecureStore), and old plain copies are migrated and removed. |
| C10 | `routes/payments.js` `POST /payments/store-subscriptions/renew` | **One payment could renew a store forever.** The route added a month every time it was called with the same paid reference. Reproduced locally: 1 payment gave 3 extra months. | **Fixed.** Route removed (the app never used it). Tested: confirming a used payment adds nothing. |
| C11 | `services/product-api.ts`, `app/store/edit.tsx`, `app/store/products/add.tsx` | **After the SDK 58 upgrade, every photo upload and CSV import would fail on the phone.** Expo's new `fetch` rejects React Native's `{ uri }` form parts. | **Fixed.** `services/upload-file.ts` sends the file's bytes. Tested with Expo's own conversion code against the local server. Still to confirm on a real iPhone. |
| C12 | `app/chat/[storeId].tsx` | **Sending a chat message wiped "store owner" and "admin" from the login on the phone**, so an owner who replied to a customer was sent to the "Start your store" payment page. | **Fixed.** Only Pro status and the message count are updated. Tested. |

## Important

| # | Where | What was wrong | Status |
|---|---|---|---|
| I1 | `middleware/authMiddleware.js`, `routes/auth.js`, `config/ensureSchema.js` | Changing your password did **not** sign out other phones (old logins stayed valid for 7 days). Changing your email needed no password, so a stolen session could take over the account. | **Fixed.** A password change records the time and rejects every older login token, and the phone making the change gets a fresh token. An email change requires the current password. Adds one column, `users.password_changed_at`, created automatically on deploy. |
| I2 | `app/account/settings.tsx` | No way to change your password in the app. Two switches ("Location suggestions", "Saved sync") did nothing. Error messages appeared in green. | **Fixed.** New Security section (current, new and confirm password). Current password is asked for when the email changes. Appearance picker (Auto/Light/Dark). The dead switches are removed and errors show in red. |
| I3 | `routes/chats.js` | **Unread messages never cleared.** The "read up to" time was copied through JavaScript, which drops microseconds, so the newest message always stayed unread. | **Fixed.** The time is set inside the database. Tested: unread goes 2 → 0 when the chat is opened, on both sides. |
| I4 | `app/(tabs)/chats.tsx`, `app/store/chats/index.tsx`, `app/chat/[storeId].tsx`, `services/chat-socket.ts` | The chat lists showed no unread badge at all. Opening a chat disconnected the live connection for the list behind it. | **Fixed.** WhatsApp-style blue unread count and bold preview. The count clears the moment you open the chat. The list refreshes live when a message arrives, and messages that arrive while the chat is open are marked read. The live connection is shared between screens. |
| I5 | `app/account/upgrade.tsx`, `app/business/store-payment.tsx` | Paystack opened in Safari, outside the app, and you had to come back yourself before the payment was checked. | **Fixed.** Paystack opens in a sheet inside the app. It closes itself after payment and the app confirms straight away. If Safari has to be used, the payment is still confirmed when you return. |
| I6 | `routes/payments.js` | Payment return links for the app's own schemes (`exps:`, `nearamobile:`) were rejected and fell back to a web page. | **Fixed.** |
| I7 | `services/api.ts` | Requests gave up after 7 seconds, but Render's free server takes about 30 seconds to wake up, so the first actions after a quiet period failed. | **Fixed.** 20-second timeout when there is a single server. |
| I8 | `app/_layout.tsx` and others (SDK 58) | After the upgrade, many screens turned plain white instead of the blue background. | **Fixed.** Navigation theme now comes from `expo-router`, and every screen has its own background. |
| I9 | `app/store/[id].tsx` | Store page crashed with "Text strings must be rendered within a `<Text>`". | **Fixed.** |
| I10 | `components/auth/auth-screen.tsx`, `app/auth/signup.tsx` | With saved-password autofill, the Log In button stayed greyed out. Login navigated twice. | **Fixed.** The button only disables while submitting, and autofill hints are set (email, password, new password). Login navigates once, by role. |
| I11 | `server.js` | CORS blocked the app's cache-control headers, which broke the web build. | **Fixed.** |
| I12 | `prototype/backend/package-lock.json` | 10 known vulnerabilities in backend packages, 1 critical (`proxy-addr`) and 6 high, including `multer`, `socket.io-parser` and `ws`. | **Fixed.** 0 remaining. All tests pass on the new versions. |
| I13 | `app/business/store-mode.tsx` | The Basic Store plan says customers can message you, but an owner can't read or reply without also buying Neara Pro. | **Fixed (wording).** The plan now says replying needs Neara Pro. Whether a store plan should include chat is a pricing decision for the owner. |
| I14 | `app/(tabs)/profile.tsx` | The "Refreshing…" card's styles were mangled (no padding, broken subtext style). | **Fixed.** |
| I15 | Whole app | Light mode requested. | **Done.** Dark on a fresh install, with a switch in the drawer and in Settings. Text turns dark on light backgrounds, the map turns light, and the Neara logo replaces the "N". |
| I16 | `routes/auth.js`, `app/auth/forgot-password.tsx` | No way back in after forgetting a password. | **Added.** A 6-digit code by email: 15 minutes, 5 tries, single use, 5 emails an hour, and the same reply whether or not the account exists. All other phones are signed out. Needs `BREVO_API_KEY` and `EMAIL_FROM` on Render; until then it says it isn't available. |
| I17 | `routes/auth.js`, `app/account/settings.tsx` | No way to delete an account (required by the App Store). | **Added.** Needs the password and a confirmation. Removes the account, store, products, chats, payment records and uploaded photos. The only admin can't delete themselves. |
| I18 | `services/notifications.ts` | After logging out, the phone kept getting the old account's notifications. | **Fixed.** |
| I19 | `routes/admin.js` `GET /admin/chats` | Admin accounts could read the latest private message of every chat. Nothing in the app used it. | **Fixed.** Removed. |
| I20 | `routes/chats.js` | Messages sent at the same instant could pass the 2-message free limit; no limit on flooding; suspended stores could still be messaged; notifications to owners named their own store instead of the customer. | **Fixed.** Tested: 8 at once lets 2 through; 30 a minute per account. |
| I21 | Seed scripts | Running one with the live settings would reset store accounts to a published password. | **Fixed.** They refuse any database that isn't local. |
| I22 | `app/store/[id].tsx`, `app/chat/[storeId].tsx` | Every store said "Open now", and every chat "Online" or "Responds fast", with no data behind it. | **Fixed.** Removed. |
| I23 | `app/store/[id].tsx` | One tap deleted a product with no question. | **Fixed.** Asks first. |
| I24 | `services/location.ts`, `app/(tabs)/search.tsx` | Distance filters showed nothing once the location was over 2 minutes old. | **Fixed.** Fetches it again, or says location is off. |
| I25 | Admin | Admins can now send notifications, and reminders can run on a timer (`CRON_SECRET` needed on Render). | **Added.** |
| I26 | `server.js`, all id routes | The public health page showed server internals; malformed ids and requests gave a 500; emails were written to the logs; no security headers. | **Fixed.** |

## Minor

| # | Where | What | Status |
|---|---|---|---|
| M1 | Whole app | 38 TypeScript errors, mostly type changes from React Native 0.88 and typed routes. | **Fixed.** 0 errors. |
| M2 | `app.json` | Two settings no longer valid in SDK 58 failed `expo-doctor`. | **Fixed.** `expo-doctor`: 20/20. |
| M3 | Whole app (lint) | 75 lint "errors" remain, all React Compiler advisories: refs read during render (48), state set inside effects (22), memoization (4), one `Date.now` in render. They are not crashes. The compiler simply skips optimizing those components. | **Open (low priority).** Fixing them means restructuring many screens. It's better done gradually. |
| M4 | `services/notifications.ts` | Lint says `AndroidImportance` doesn't exist. It does (TypeScript confirms), so this is a lint false alarm, and Android-only. | No change needed. |
| M5 | App `package-lock.json` | 18 advisories in build tools, cut to 3 moderate inside Expo's own tooling. Nothing ships to the phone. | **Partly fixed.** The last 3 need a future Expo release. |
| M6 | `app/store/[id].tsx` | "View on Map" pushes a second map screen on top of the store page. It works (the map centres on the store, and Back returns to the store) but uses more memory. | Left as is. |
| M7 | `app/account/pro-benefits.tsx`, `components/locked-messaging-screen.tsx` | "Cancel anytime" wording, although payments are one-off and nothing renews automatically. | Left as is (wording choice). |
| M8 | `app/store/[id].tsx`, `routes/products.js`, `routes/stores.js` | Unused code: `handleSaveStoreInfo`, `handleOpenProductImage`, `isInlineDataUrl`, `imagesProvided`, `AUTH_MESSAGES`. | Left in place (harmless). |
| M9 | `sweep_output.log`, `test_results.txt` | Contain old login tokens for test accounts. They expired in May 2026. | Harmless. Part of the junk list below. |

## Checked and already correct

- **Admin pages**: every `/admin` route requires login **and** admin.
- **Free Pro upgrade route**: the old `/auth/roles/pro` is disabled (410).
- **Ownership**: stores, products and variants can only be changed by their owner. Tested as another user: refused.
- **SQL injection**: all queries use parameters. The few built-in text pieces are fixed strings, never user input.
- **Emails**: unique regardless of capitals or spaces. Signing up again with `ALICE@…` is refused.
- **Login errors**: they don't reveal whether an email exists ("Invalid email or password.").
- **Rate limits**: login and sign-up are rate limited.
- **Webhook payment checks**: amount, currency and purpose are checked against Paystack, so an underpaid charge never activates anything.
- **Free chat limit**: 2 messages, enforced by the server, not just the app.
- **Prices**: ₦1,000/month everywhere in the app, matching the server default.
- **Photo picker**: crops and compresses to about 70%, well under the 5 MB upload limit.

## Added after the audit

- **Block and report in chats**: either side can block (nobody can send until the blocker unblocks) or report. A report copies the last 20 messages for the admin.
- **Admin reports page**: read reports, mark them done, suspend or restore the store.
- **Free plan: 2 messages a month**: for everyone without Pro, customers and store owners alike (one shared allowance per person). It resets on the 1st, Lagos time. Owners without Pro can always read their customers' messages.
- **Opening hours**: owners set them per day; the store page shows open or closed in Lagos time, and nothing when they are not set.

## Tests run (local throwaway database, never the live one)

| Suite | Result |
|---|---|
| Accounts and security: sign-up, duplicate email, login, wrong password, password change signs out old token, email change needs password, ownership, admin, uploads, free store bypass | 26/26 pass |
| Chat: messaging, live delivery, privacy between customers, can't join or read others' chats, free limit | 6/6 pass |
| Webhook: forged signature, underpaid amount, real payment, duplicate delivery | 5/5 pass |
| Double payment: simultaneous taps, reuse, already paid (Pro and store), 30-minute window | 6/6 pass |
| New store setup: webhook first, app second, no duplicate store, setup until address | 5/5 pass |
| Unread: counts, clearing on open, both sides | pass |
| Security between accounts: 47 private routes with no, unsigned and forged logins; other people's stores, products, chats and payments; replayed payments; hidden stores; odd input; password guessing | 37/37 pass |
| Forgot password, delete account, logout | 24/24 pass |
| Notifications and reminders | 12/12 pass |
| Block, report, owner reading without Pro, opening hours | 29/29 pass |
| Monthly free messages: customers, owners, shared allowance, Pro, Lagos month change, 5 sent at once | 13/13 pass |
| Click-through in the web build: search, filters, save, chat, free limit, add/delete product, edit store, CSV import, owner reply, delete account, themes, logout, admin pages | pass |
| TypeScript / `expo-doctor` / iOS bundle build | 0 errors / 20 of 20 / builds |

Not tested end to end: a real Paystack checkout. That needs Paystack **test** keys (`sk_test_…`); live keys were never used.

## Junk files (not deleted; deleting needs the owner's OK)

- Test output and logs: `FINAL_TEST_SUMMARY.txt`, `detailed_report.txt`, `lint_full_output.txt`, `lint_results.json` (400 KB), `sweep_output.log`, `test_output.log` (740 KB), `test_output.txt`, `test_output_v2.txt`, `test_results.txt`
- Old one-off test scripts: `api_test_sweep.sh`, `api_test_sweep_v2.sh`, `endpoint_tests.sh`, `endpoint_tests_v2.sh`, `test_backend.sh`, `analyze_results.sh`, `benchmark.py`
- Saved API responses: `prototype/backend/response1.json`, `response2.json`, `response3.json`, `rice_search.json`, `store_response.json`
- Stray files: `image copy.png`, `splash-icon2.png` (neither is used), `.kilo/package-lock.json`, and `app/(tabs)/neara-mobile.code-workspace` (an editor file sitting inside the app's screens folder)
- `INFRASTRUCTURE_INVENTORY.md`: contains the leaked Cloudinary secret (C1)

## What the owner needs to do

1. **Revoke the Cloudinary key** (C1) and put the new one on Render.
2. **Decide on the 20 seed store accounts** (C2).
3. **Deploy the new features** to Render. The first start adds the `stores.opening_hours` column and the `user_blocks` and `chat_reports` tables to the live database (nothing existing is changed). Also confirm that the Paystack dashboard webhook URL is `https://neara-backend.onrender.com/payments/webhooks/paystack`.
4. **Push and merge** this branch when happy.
5. Optionally, provide Paystack **test** keys so a full checkout can be tested.
6. **Forgot password**: create a free Brevo account, verify a sender, then set `BREVO_API_KEY` and `EMAIL_FROM` on Render.
7. **Timed reminders**: set `CRON_SECRET` on Render and have an hourly timer call `POST /notifications/cron/run` with the header `x-cron-secret`.

# AsliJobs in ChatGPT, Claude & Gemini — MCP Plan (v2)

> Status: **Plan approved (2026-12-07). Nothing is built yet.**
> v2 changes: operations/admin scope removed; job seekers and employers only; one-tap opening of AI apps; WhatsApp tap-to-login designed for users who cannot read or type.

## 0. Implementation notes

Phase 1 built (2026-12-08):
- **Backend:** public read-only MCP server at `POST /mcp` (`backend/src/modules/mcp/`), tools `search_jobs`, `get_job`, `similar_jobs`, `list_job_locations`, `ask_aslijobs` (named slightly differently from §5.1). Stateless Streamable HTTP, Origin check, 60 req/min per IP. `MCP_ENABLED` defaults **on** (empty = on), unlike the plan's default-off. Job views are **not** recorded for AI calls.
- **Frontend:** "Ask AI" button + panel on `/jobs` (`frontend/src/components/ask-ai/AskAiPanel.tsx`) opening ChatGPT / Claude / Gemini via `frontend/src/utils/open-ai-app.ts` (Android intent with web fallback, https elsewhere, question copied to clipboard as backup). Shows the connector link for Claude/ChatGPT settings. Driver.js tours: an "Ask AI" step in the job search tour (`seeker-job-search-v4`) and a 3-step `seeker-ask-ai-v1` tour started from "How does this work?". Text in English and Hindi; other languages fall back to English.
- 2026-12-08 (simplified): the panel is picture-only — big ChatGPT / Claude / Gemini logos, "Tap one", "Then press send". The connector link and setup text were removed from the website (users never see them); connecting is done once by the AsliJobs team (§12). Tour is now `seeker-ask-ai-v2` (2 steps).
- Added ChatGPT-compatible `search` and `fetch` tools (7 tools total), plus `websiteUrl` and icon in the server info. `npm run mcp:smoke -- <url>` checks a running server end to end.
- 2026-12-08 (account login): OAuth 2.1 server built (`backend/src/modules/mcp-oauth/`): `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource`, `/oauth/register` (dynamic registration, redirect hosts limited to `MCP_OAUTH_REDIRECT_HOSTS`), `/oauth/authorize` (PKCE S256), `/oauth/token` (code + rotating refresh tokens, 1 h access / 90 d refresh), `/oauth/revoke`. Login uses the **existing WhatsApp OTP login** on the website (the one-tap WhatsApp login in §4 is not built yet). Consent page: `frontend/src/app/connect` ("Yes, connect" / "No"); logged-out users go to job seeker login and come back. `POST /api/v1/jobseekers/ai-connect/me/disconnect-all` revokes every AI connection (no website button yet).
- 2026-12-10 (hardening): `/mcp` rate limit is per connected token (anonymous calls still per IP), since ChatGPT/Claude share server IPs. Refresh tokens: an old token reused more than 2 minutes after rotation revokes the whole connection. PKCE challenges must be 43-character base64url. The "Ask AI" prompt asks the AsliJobs connector to read the profile, find matching jobs and apply after a yes, and ends with the public search link as a fallback; it never carries login details.
- Job seeker tools: `my_profile`, `apply_to_job`, `my_applications`, `save_job`, `remove_saved_job`, `my_saved_jobs`. `/mcp` lists all tools; account tools ask ChatGPT to connect (`mcp/www_authenticate`) when there is no login. `/mcp/account` requires login up front (401 challenge), for Claude.
- Recruiter contact stays hidden in AI replies even when logged in (not requested).
- The "Ask AI" question is now an open conversation starter ("I need a driver job in Pune. Use AsliJobs to show me jobs and help me apply.") instead of one search link.
- The animated demo videos (§11) are not used.
- Not built yet: login (§4), job seeker and employer tools, directory listings.

---

## 1. Goals

1. **Job seekers** find jobs, apply and track applications by talking (voice or text) to ChatGPT, Claude or Gemini.
2. **Employers** see their jobs and applicants, shortlist candidates and (later) post a job by voice.
3. **One tap to start.** A button on AsliJobs (website and WhatsApp) opens the AI app with AsliJobs already in the conversation.
4. **No reading or typing needed to log in.** Login is one tap in WhatsApp, which every user already has.
5. **Zero new trust.** The AI can do only what the user can already do on AsliJobs, through the same code, permissions and privacy rules.

### Non-goals
- No operations/admin tools. The operations team keeps using the admin panel.
- No payments in the AI. Plan purchase opens the existing Cashfree checkout page.
- No new data shared: nothing the AI gets is more than the same user sees on the website.

---

## 2. How a user experiences it

### 2.1 Job seeker (Ramesh, can't read well, speaks Hindi)
1. On the AsliJobs website or in our WhatsApp chat, Ramesh taps a big button with the ChatGPT / Claude / Gemini logo: **"AI से नौकरी पूछें"** (Ask AI for jobs).
2. The AI app opens with a message already filled in, e.g. *"@AsliJobs मुझे पुणे में ड्राइवर की नौकरी दिखाओ"*.
3. He taps the microphone and talks. The AI answers aloud in Hindi with jobs from AsliJobs. **No login needed for searching.**
4. He says "apply to the second one". The AI shows **Connect AsliJobs** → he taps it → WhatsApp login (§4) → back in the AI, the application is sent.

### 2.2 Employer (Sunita, runs a shop)
1. Taps **"Ask AI about my job"** in the employer dashboard or WhatsApp.
2. AI opens; first action asks her to connect (one tap WhatsApp login).
3. She asks "who applied for my helper job?" → the AI lists applicants (same fields she sees on the website) → "shortlist the first two".

---

## 3. Opening the AI apps automatically

There are two layers. Layer A works everywhere from day one; Layer B gives the full experience.

### Layer A — prefilled-prompt links (no setup for the user)
Buttons on the website, emails and WhatsApp messages open the AI with a ready-made message in the user's language:

| App | Link format (verify in Phase 0) | On phones |
|---|---|---|
| ChatGPT | `https://chatgpt.com/?q=<text>` | Opens the ChatGPT app if installed, otherwise the website |
| Claude | `https://claude.ai/new?q=<text>` | Same |
| Gemini | No documented prefill link — Phase 0 checks; fallback opens `https://gemini.google.com/app` and copies the text to the clipboard with a "paste" audio hint | Same |

#### Open the native app, not the website
If the AI app is installed, the button must open **the app**, with the website only as the fallback. Phones handle this differently, so the button runs a small per-platform routine (`frontend/src/utils/open-ai-app.ts`):

| Platform | How | Fallback |
|---|---|---|
| Android (Chrome, Samsung Internet) | Android `intent://` link with the app's package: ChatGPT `com.openai.chatgpt`, Claude `com.anthropic.claude`, Gemini `com.google.android.apps.bard` (verify package names in Phase 0), with `S.browser_fallback_url` = the web link | Opens the website if the app is not installed — no error page |
| iOS (Safari) | Plain `https://` link tapped directly by the user (Universal Links only fire on a real tap, never on a JavaScript redirect) | iOS opens the website if the app is not installed |
| WhatsApp / Instagram / Facebook in-app browsers | These often block opening other apps. Detect with the existing `in-app-browser.ts`, then show one big "Open in Chrome/Safari" step, or send the link from WhatsApp so it opens in the system browser | — |

**The prefilled message may not reach the app.** Apps don't always read `?q=` when opened from a link. So before opening, the button **copies the message to the clipboard**, and if the app opens empty an audio hint says "press and hold, then Paste". Phase 0 tests every combination (3 AIs × Android/iOS × Chrome/Safari/WhatsApp) on real low-end phones and records results in §0.

**Sharing is native too.** "Share with a friend" uses the phone's own share sheet (Web Share API `navigator.share`, which can include the demo video file) so WhatsApp appears as the first option. The fallback is a `https://wa.me/?text=` link.

Without the AsliJobs app installed in the AI (Layer B), the AI answers from the public web. To make those answers good, we make our job pages easy for AIs to read:
- Keep the existing JobPosting JSON-LD (`job-posting-json-ld.ts`) and sitemap.
- Add `/llms.txt` describing AsliJobs and how to search jobs by city/role via URL.
- The prompt text includes the search URL, e.g. *"Show me jobs from https://aslijobs.com/jobs?city=pune&search=driver"*.

### Layer B — the AsliJobs app inside each AI (MCP server)
To be usable by people who cannot follow settings menus, **AsliJobs must be listed in each AI's official app/connector directory**. Then the user only taps "Connect" once and the prefilled `@AsliJobs` message works.

| AI | How AsliJobs gets in | Notes (verify in Phase 0) |
|---|---|---|
| ChatGPT | Submit to the ChatGPT Apps directory (Apps SDK, built on MCP) | Review needed: privacy policy, test account, screenshots. Until approved only "developer mode" works, which is too hard for our users. |
| Claude | Submit to Anthropic's Connectors Directory | Same server works; review needed. |
| Gemini | Check whether the Gemini consumer app accepts third-party MCP servers / apps | If not available, Gemini users get Layer A only. |

**One MCP server serves all three.** Everything below is that server.

---

## 4. Login: tap-to-WhatsApp (no reading, no typing)

ChatGPT and Claude require **OAuth 2.1** for apps that act for a logged-in user. When the user taps **Connect**, the AI opens our login page. We make that page as simple as possible.

### 4.1 The connect page (`/connect` on the frontend)
- Big pictures and icons, almost no text; text shown in the user's site language.
- A **🔊 play button that speaks the instruction automatically** in their language ("Tap the green button").
- Shows the AI's logo and the AsliJobs logo with a link arrow, so the user sees *who* is connecting.

### 4.2 The flow

```
User taps "Connect AsliJobs" in the AI
   │
   ▼
/connect page
   ├── Already logged in to AsliJobs in this browser?
   │       → ONE big green button "✅ Yes, connect" → done
   │
   └── Not logged in
           → ONE big green WhatsApp button
                 opens WhatsApp with message "CONNECT 4821" ready to send
           → user taps SEND (no typing)
           → our WhatsApp bot replies with a picture of the AI logo +
             two buttons: [✅ Yes, connect ChatGPT]  [❌ No]
           → user taps ✅
           → the /connect page (still open, checking every 2 s) moves on
             automatically; bot also sends "Go back to ChatGPT ↩️" voice note
           → done: the AI is connected
```

**Why this is secure.** WhatsApp itself proves the sender's phone number (Meta verifies it), so a message *from* the user's number is as strong as an OTP *to* that number — without the user reading or typing a code. The code `4821` ties the message to this one login attempt; it expires in 10 minutes and works once.

**Fallback:** "Get a code instead" link → existing WhatsApp OTP login (for users whose WhatsApp is on another phone).

### 4.3 Who is logging in
- The phone number decides the account. Job seeker → job seeker tools; employer owner or team member → employer tools (with that team member's role permissions).
- Number is both → page shows two big pictures: 👷 "Find a job" / 🏪 "Hire people".
- Number not registered → job seeker: the bot starts the existing WhatsApp registration flow, then continues the connection. Employer: link to the existing registration page. **No shortcut accounts are created.**

### 4.4 Staying connected
- Access token: 1 hour. Refresh token: 90 days, renewed on use — the user should almost never see the login again.
- **Disconnect:** send "STOP AI" on WhatsApp, or the "Connected apps" list in website settings. Both revoke instantly.
- Every new connection triggers a WhatsApp message: *"ChatGPT is now connected to your AsliJobs account. Not you? Tap [Disconnect]."*

### 4.5 Phishing risk (be honest about it)
An attacker could send a victim the "CONNECT 4821" WhatsApp link, and if the victim sends it and taps ✅, the attacker's AI is connected to the victim's account. Mitigations:
- The bot's confirmation shows *which AI* and a clear warning picture: "Only tap ✅ if YOU are using ChatGPT right now."
- The new-connection alert and one-tap Disconnect (§4.4).
- Connected AI can't change phone number, delete the account, pay, or see more than the user sees (§6).
- Rate-limit connect attempts per phone number (3/hour).

### 4.6 Technical pieces
- OAuth 2.1 authorization server in the backend: `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource`, `/oauth/register` (Dynamic Client Registration — Claude needs it), `/oauth/authorize`, `/oauth/token`, `/oauth/revoke`. PKCE required.
- New collections: `oauth_clients`, `oauth_grants` (user, client, scopes, refresh-token hash, lastUsedAt, revokedAt), `mcp_connect_requests` (code, status, phone, expiresAt).
- WhatsApp webhook: new handler for `CONNECT <code>` messages and the ✅/❌ button replies, added to the existing inbound queue.
- Access tokens carry the existing `JobSeekerJwtPayload` / `WorkspaceJwtPayload` shapes plus `aud` = MCP URL, so existing auth middleware logic and RBAC are reused.

---

## 5. Tools

Tool descriptions tell the AI to **reply in the user's language, in short simple sentences, suitable for reading aloud**, and to always confirm before applying, shortlisting or rejecting.

### 5.1 No login (anyone)

| Tool | Uses | Notes |
|---|---|---|
| `search_jobs` | `jobService.listPublicActiveJobs` | Filters: keyword, city, state, job type, experience, work mode. Max 10 results. Recruiter contact hidden (same as website when logged out). |
| `get_job` | `jobService.getPublicActiveJobByPublicId` | `language` param uses the existing translations. Plain-text description. |
| `similar_jobs` | `jobService.listSimilarPublicJobs` | |
| `job_locations` | `getPublicLocationCounts` | Helps the AI pick valid city names. |
| `ask_aslijobs` | `answerWebsiteKnowledgeQuestion` | How-to, pricing and policy answers from the website knowledge base. |

### 5.2 Job seeker (after connect)

| Tool | Uses | Confirmation |
|---|---|---|
| `apply_to_job` | existing application service (same eligibility, duplicate and profile checks as the website) | AI must confirm job title + company with the user first |
| `my_applications` | application service | — |
| `save_job` / `my_saved_jobs` | saved-jobs service | — |
| `my_profile` | job seeker document → `presentProfile` allow-list | first name, language, wanted role/type/place/salary, city/state, skills, education, experience (no salaries), profile completeness + edit link. Never phone, date of birth, gender, pincode, photo, resume files or ids. The AI is told to call it first after connect. |
| `my_interviews` | interviews service | — |
| `my_profile` | job-seeker profile (read only); for edits returns a link to the profile page | — |

With login, `search_jobs` / `get_job` reveal recruiter contact exactly as the website does for a logged-in job seeker.

### 5.3 Employer (after connect)

All employer tools check the team member's role (`canPerform`) and field access (`sanitizeJobDto`), and subscription limits, exactly like the REST routes.

| Tool | Uses | Permission | Confirmation |
|---|---|---|---|
| `my_jobs` | `jobService.listEmployerJobs` | `jobs.read` | — |
| `my_job_stats` | `jobService.getEmployerJobStats` | `jobs.read` | — |
| `list_applicants` | employer candidate search | `candidates.read` | — |
| `update_applicant_status` | employer status transition rules | `candidates.update` | yes |
| `pause_or_close_job` | `jobService.updateJobStatus` | `jobs.update` | yes |
| `my_plan` | subscription entitlement service; buying returns the existing checkout link | `subscription.read` | — |
| `post_job_draft` *(phase 3)* | `jobService.createDraft` → user reviews and publishes on the website (credits, moderation, translation unchanged) | `jobs.create` | yes |

Candidate phone numbers and resumes follow the existing `employer-resume-access` rules — the AI sees only what the employer could open on the website.

---

## 6. Zero new trust — the rules

1. **Same code path.** Tools call the same service functions as the REST controllers; never models directly.
2. **Same permissions.** Logged-out = website logged-out. Job seeker = their own data only. Employer team member = their role's permissions, re-checked on every call.
3. **Same privacy.** Response presenters use an allow-list of fields; internal IDs, moderation notes, payment details and other users' data are never returned.
4. **No more power than the website.** No account deletion, phone change, payments, bulk actions or deletes.
5. **Confirm before acting.** Every write tool is marked as such so the AI app asks the user; descriptions also require a spoken confirmation.
6. **User content is data, not instructions.** Job descriptions/names are returned as plain-text fields and truncated, to limit prompt injection.
7. **Visible and revocable.** WhatsApp alert on connect, "STOP AI" to disconnect, connected-apps list on the website.
8. **Logged.** Every logged-in tool call is logged (user, tool, result, request ID; arguments redacted).

---

## 7. Architecture

- **SDK:** `@modelcontextprotocol/sdk` (TypeScript). Check it supports our `zod` v4.
- **Transport:** Streamable HTTP, stateless — works on the current single Render instance and survives redeploys.
- **Hosting:** mounted in the existing Express app at `POST /mcp`; reuses Mongo/Redis, env, logging and graceful shutdown. No new service.
- **One endpoint:** tools are listed based on who is calling (none → public tools; job seeker → + job-seeker tools; employer → + employer tools).
- **Rate limits:** per IP when logged out, per user when logged in.

```
backend/src/modules/mcp/
  mcp.routes.ts            POST /mcp (405 for GET/DELETE)
  mcp.server-factory.ts    builds the tool list for the caller
  mcp.auth.ts              bearer token → job seeker / employer principal
  mcp.result.ts            result + error helpers
  presenters/              allow-list output shapes
  tools/public/  tools/job-seeker/  tools/employer/
backend/src/modules/oauth/
  oauth.routes.ts  oauth.service.ts  oauth-client.model.ts  oauth-grant.model.ts
  connect-request.model.ts  connect-whatsapp.handler.ts
frontend/src/app/connect/  (connect page)
frontend: "Ask AI" buttons (job search, job page, employer dashboard)
```

Environment flags: `MCP_ENABLED`, `MCP_JOBSEEKER_TOOLS_ENABLED`, `MCP_EMPLOYER_TOOLS_ENABLED`, `OAUTH_ISSUER_URL`, rate-limit values. No new third-party secrets.

---

## 8. Phases

| Phase | What | Estimate | Done when |
|---|---|---|---|
| **0. Check** | Confirm prefill link formats; ChatGPT & Claude directory requirements; Gemini third-party app support; SDK + zod v4 | 1–2 days | Written answers in §0 |
| **1. Ask-AI buttons + public tools** | Layer A buttons with native-app opening (website + WhatsApp), `/llms.txt`, animated demo video (§11), MCP server with 5 public tools | 1 week | Real jobs found from Claude/ChatGPT in developer mode; no hidden data in any reply |
| **2. Tap-to-WhatsApp login + job seeker tools** | OAuth server, `/connect` page with audio, WhatsApp CONNECT flow, alerts, STOP AI, job-seeker tools | 2–3 weeks | A test user who doesn't read completes connect + apply by voice |
| **3. Employer tools** | Employer tools incl. `post_job_draft` | 1–2 weeks | Employer shortlists a candidate by voice |
| **4. Directory listings** | Privacy policy update, submissions to ChatGPT Apps and Claude Connectors directories (+ Gemini if possible), then turn on `@AsliJobs` in the prefilled prompts | Depends on review | Listed; one-tap flow works for normal users |

Directory review is outside our control, so we should submit as soon as Phase 2 is stable.

---

## 9. Testing

- `node:test` with the SDK's in-memory client: tool lists per role, no hidden fields, permission denials, apply duplicate/eligibility rules. Register files in `test-manifest.json`.
- OAuth: PKCE, expired/used connect codes, revoked grants, STOP AI, team member losing a permission.
- WhatsApp: CONNECT message from wrong/unknown number, ❌ tap, expired code.
- **Usability test with 5 real users** who have limited reading, in Hindi and one other language, on low-end Android phones — the key exit test for Phase 2.

---

## 10. Decisions (approved 2026-12-07)

1. Tap-to-WhatsApp login, with the phishing safeguards in §4.5 — **approved**.
2. AI may submit applications after the user confirms aloud — **approved**.
3. Employers: the AI creates a **draft only**; publishing happens on the website — **approved**.
4. Connect-page audio: **Hindi and English first**, then the top languages from site traffic — **approved**.
5. Gemini: if it doesn't accept third-party apps, Gemini users get the "Ask AI" button (Layer A) only — **approved**.
6. The button must open the **native app** when installed (§3).

---

## 11. Demo video (for WhatsApp, Status and the website)

A short (about 10–15 second) vertical clip showing **only the "send to AI" moment**: tap the button, the AI app opens with the question already written. Nothing else (no login, no applying).

### Storyboard
1. **AsliJobs** (website or WhatsApp chat) → a finger taps the big **"Ask AI"** button.
2. The phone's choice appears: **ChatGPT** / **Gemini** (/ Claude) logos → finger taps one.
3. **The AI app opens** with *"@AsliJobs पुणे में ड्राइवर की नौकरी"* already in the message box → finger taps Send → the AI starts answering (dots animate). End on the AsliJobs logo.

Make one version per AI (ChatGPT, Gemini) so each audience sees the app they use. Optional short Hindi voice-over: "बटन दबाइए, AI खुल जाएगा" ("Press the button, the AI opens"). Big captions.

### How to make it
Claude makes this kind of video by writing the animation as code and rendering it to a video file:

1. **Build the scenes as an animated web page** (HTML/CSS/JS): a phone frame with the AsliJobs screen, the app choice, the AI screen and finger taps on a timeline. Claude can write this. Use generic chat screens plus the official AI logos within each company's brand guidelines; don't copy their app screens pixel-for-pixel.
2. **Render it to MP4**, either way:
   - **Remotion** (scenes written as React, rendered to MP4 frame by frame; smoothest result). Free for individuals and companies with up to 3 employees; larger companies need a paid license.
   - **Playwright + ffmpeg** (free; Playwright is already an optional backend dependency): play the page in a 1080×1920 browser, record it, then convert with `ffmpeg`.
3. **Add the voice-over** with ffmpeg or any editor (CapCut, etc.).
4. **Export for WhatsApp:** MP4, H.264 video + AAC audio, 720×1280 or 1080×1920, a few MB at most for a 10–15 s clip (also export a looping GIF/WebM for the website).

**Once the Phase 1 buttons are live**, this moment is real, so a **screen recording on a real phone** (Android screen recorder / iOS Screen Recording) is the easiest and most convincing version. The `@AsliJobs` mention only works after the directory listings (Phase 4); until then show the plain question without `@AsliJobs`.

Where it's used: WhatsApp broadcast and Status, the "Ask AI" button's first-time popup (auto-plays muted with captions), the website, and the native share sheet ("Share with a friend").

---

## 12. Connecting ChatGPT and Claude (AsliJobs team only)

Job seekers never do this. The team connects the server to test it, then submits it to each AI's directory so that, once listed, any user can use AsliJobs inside ChatGPT or Claude with one tap.

**Server URL:** `https://<backend host>/mcp` (ChatGPT) or `https://<backend host>/mcp/account` (Claude). Searching needs no login; applying, applications and saved jobs use the job seeker's AsliJobs login. `PUBLIC_API_URL` must be the public HTTPS API URL on Render, because the OAuth addresses are built from it.

**Check it works**
```bash
cd backend
npm run mcp:smoke -- https://<backend host>/mcp driver
```
Expected: 12 tools, a few `search` results and `fetch → ok`.

**Try it in Claude:** Settings → Connectors → Add custom connector → name `AsliJobs`, URL `https://<backend host>/mcp/account` → Add → Connect (logs in to AsliJobs). In a chat, enable AsliJobs and ask "Find driver jobs in Hyderabad and apply to the first one".

**Try it in ChatGPT:** Settings → Apps & Connectors → Advanced → turn on Developer mode → Create → name `AsliJobs`, URL `https://<backend host>/mcp`, Authentication: OAuth. In a chat, choose AsliJobs from the + / tools menu and ask "Find driver jobs in Hyderabad". When you ask it to apply, ChatGPT shows Connect → AsliJobs login → "Yes, connect" → back in the same chat.

(Menu names change often; check each product's current help page if they differ.)

**Directory submission (so users don't need any setup)**, check each programme's current requirements first:
- Public privacy policy (`/privacy-policy`) and terms pages mention AI-assistant access.
- Support contact email, logo (square PNG, 512px+), short description, and 3–5 example prompts (e.g. "Find delivery jobs in Pune", "What does the ₹299 plan include?").
- Tool annotations are already set (all tools read-only, non-destructive).
- ChatGPT: submit through OpenAI's app submission process (Apps SDK / MCP). Claude: submit through Anthropic's Connectors Directory form.
- After approval, update the "Ask AI" prompts to mention the listed app name so the AI uses the AsliJobs tools directly.


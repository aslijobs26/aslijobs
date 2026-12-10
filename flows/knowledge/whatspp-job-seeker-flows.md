# WhatsApp Flows for Job Seekers: Brainstorm

Scope: job seekers only (blue and grey collar). No employer flows.
Source: aslijobs.com, reviewed 2026-11-23. Pages behind login (profile, apply, saved jobs) and the job detail page did not load, so those parts are inferred from the guide and FAQ text.

---

## 1. What the website does today (job seeker side)

| Area | What exists |
|---|---|
| Positioning | "India's Jobs Platform for Blue & Grey Collar Workforce". Hero: "Find Jobs Easy. On WhatsApp." Free for seekers, verified employers |
| Login | WhatsApp number + OTP only (`/job-seeker/login`, `/job-seeker/register`: Full Name + WhatsApp Number) |
| Profile fields | Name, mobile, location (State, City, Area, Locality), preferred language, job category, skills, experience, expected salary, availability, plus a **job search status badge** (alerts stop when it is off) |
| Categories | Driver, Delivery & Logistics, Warehouse, Security, Construction, Hospitality, Manufacturing, Electrician, Plumbing, Housekeeping, Retail, Technician, Helper, Office Support, Other |
| Popular roles | Delivery Executive, Driver, Helper, Cook, Sales Executive, Warehouse, Security Guard |
| Search filters | Keyword, State, City, Location, Experience (Fresher to 10+ yrs), Salary (0-10K / 10-20K / 20-30K / 30-50K / 50K+), Job Type (Full Time / Part Time / Contract), Gender (Any / Male Only / Female Only), Sort |
| Job card | Title, employer, logo, posted date, city, salary/month, tags (Full Time, Fresher, Male Only…) |
| Apply | One-click apply on the web, or reply/tap Apply on a WhatsApp job alert |
| Status updates | Applied, Shortlisted, Interview scheduled, Selected, Joining confirmed (all sent on WhatsApp) |
| Languages | English, Hindi, Telugu, Tamil, Kannada, Malayalam |
| Extras | Voice search, AI matching, resume builder (`/job-seeker/my-resume`), saved jobs, interview tips, salary guide, career advice |
| Trust | "Do not pay money for job confirmation". Report fake jobs to support (WhatsApp +91 92487 19057) |

Most current jobs are in Hyderabad, so Telangana/AP is the first market. Telugu and Hindi matter most.

---

## 2. Design principles for this audience

- **Little typing.** Use lists, buttons, radio options and chips instead of free text. Many users have low literacy or type poorly.
- **Language first.** The first screen picks the language and every later screen uses it.
- **Voice wherever possible.** Accept voice notes for skills, job search and queries, then transcribe and parse them.
- **Short screens.** Ask 1-3 questions per screen and show a progress feel ("Step 2 of 4").
- **Prefill what we already know.** The phone number comes from WhatsApp and should never be asked for. Prefill the city from location sharing.
- **Trust cues on every job.** Show "Verified employer" and "No fees" on each job.
- **Works on cheap Android phones.** Keep images minimal.

Two building blocks are available:
- **WhatsApp Flows (Meta native forms).** Multi-screen forms inside WhatsApp, good for structured input such as profile, filters and apply.
- **Conversational bot messages.** Interactive lists, reply buttons, templates and location requests, good for alerts, status updates and quick actions.

---

## 3. Proposed flows

### Core (MVP)

**F1. Welcome and language selection**
- Trigger: the user's first message, a QR code or ad click-to-WhatsApp, or a "Hi".
- Steps: greet, pick one of 6 languages, accept terms/consent (opt-in for alerts), then route to F2 (new user) or F4 (returning user).
- Why it matters: it is the entry point for everything and sets the language.

**F2. Quick registration / profile creation**
- Screen 1: Full name. The WhatsApp number is captured automatically, so no OTP is needed.
- Screen 2: Job category (multi-select up to 3 with icons, e.g. Driver, Delivery, Security…).
- Screen 3: Experience (Fresher / <1 yr / 1-2 / 3-5 / 5+) and gender. Gender is needed because jobs filter by Male Only / Female Only.
- Screen 4: Location as State, City, Area (dropdowns), or "Share my location".
- Screen 5: Expected salary band, job type (Full / Part / Contract) and availability (Immediately / 15 days / 1 month).
- Output: a profile is created, the search status badge is turned ON and the first job matches are sent.
- Goal: under 60 seconds to finish.

**F3. Job search / browse**
- Inputs: category or keyword (or a voice note), city/area, salary band and job type.
- Output: an interactive list of the top 5-10 jobs, each with "View" / "Apply" / "Save", and a "More jobs" button for pagination.
- Shortcut: "Jobs near me" uses a shared location.

**F4. Job details and one-tap apply**
- Card fields: title, company, verified badge, salary, location/area, shift/timing, experience, gender, benefits (PF/ESI, food, stay, bike provided…), documents needed and interview mode.
- Buttons: Apply, Save, Share with friend, Not interested (which feeds matching).
- Pre-apply questions: optional employer screening questions (e.g. "Do you have a 2-wheeler licence?", "Own bike?", "Can you join in 7 days?").
- After applying: a confirmation message plus a safety note: "AsliJobs never asks for money".

**F5. Daily/weekly job alerts (opt-in template)**
- Content: matched jobs based on profile, location, category and availability.
- Actions: Apply / View more / Change preferences / Pause alerts (search status badge OFF).
- Frequency choice: daily, every 3 days or weekly.

**F6. Application status tracker**
- Command: "My applications" shows a list with status (Applied, Shortlisted, Interview scheduled, Selected, Joining confirmed, Rejected).
- Proactive push: a message is sent on every status change.
- From an item: withdraw the application, view the job or contact support.

**F7. Interview scheduling and reminders**
- When shortlisted: pick a slot (date/time list), confirm or reschedule.
- Details sent: address with map location pin, contact person, what to bring (Aadhaar, licence, photo) and dress code.
- Reminders: the day before and 2 hours before, with "I'm coming" / "Can't make it" buttons.
- After the interview: "How did it go?" with an outcome capture.

### Engagement and retention

**F8. Update profile / preferences**
- Edit any field, change language, change city (migrant workers move often) and toggle job search status ON/OFF.
- When the user gets a job: "Got a job?" turns alerts off and records the placement.

**F9. Saved jobs**
- View the saved list, apply or remove. Nudge: "Your saved job closes in 2 days".

**F10. Resume / bio-data builder**
- Collect work history (company, role, duration), skills, licences and education (Below 10th / 10th / 12th / ITI / Diploma / Graduate) through the Flow.
- Output: a simple PDF bio-data sent back on WhatsApp, which can be shared with any employer.

**F11. Document & skill verification (trust for employers)**
- Upload Aadhaar, Driving Licence (with type: LMV / HMV / 2-wheeler), ITI certificate and photo.
- Result: a "Verified candidate" badge, which improves shortlisting chances.
- Note: this needs a consent and privacy screen.

**F12. Refer a friend**
- The user shares a job or a referral link to friends or groups. Optional rewards or leaderboard.
- Why it matters: blue collar hiring spreads heavily by word of mouth.

### Help and safety

**F13. Report fake job / fraud**
- Pick the job, choose a reason (Asked for money / Wrong salary / Job doesn't exist / Misbehaviour), optionally attach a screenshot, then receive a ticket ID.

**F14. Help / FAQ / talk to human**
- Menu: How to apply, Change language, Delete account and Talk to support (handover to an agent).

**F15. Feedback after joining**
- Sent 7 and 30 days after "Joining confirmed".
- Questions: "Did you get the promised salary?" and "Rate employer".
- Use: feeds employer trust scores and supports retention tracking.

### Nice-to-have / later

**F16. Voice job search.** The user sends a voice note ("Hyderabad mein driver ki naukri"), which is parsed into a search.

**F17. Skill quiz / mini assessment.** Five quick MCQs per trade (e.g. electrician safety) give a skill badge.

**F18. Interview prep tips.** Short tips per role, in the user's language, sent before the interview.

**F19. Salary guide lookup.** "What does a delivery executive earn in Hyderabad?" returns a salary range.

**F20. Walk-in drives / job melas.** Nearby hiring events with RSVP and a QR pass.

**F21. Re-engagement.** For inactive users (30 days): "Still looking? 25 new jobs in your area".

---

## 4. Suggested priority

| Phase | Flows | Reason |
|---|---|---|
| P0 (MVP) | F1, F2, F3, F4, F5, F6 | Full loop: onboard, discover, apply, track |
| P1 | F7, F8, F13, F14 | Improves conversion to hire, adds safety and self-service |
| P2 | F9, F10, F11, F12, F15 | Retention, trust and growth |
| P3 | F16-F21 | Differentiators |

---

## 5. Open questions to decide

1. Is the website OTP login still needed, or is WhatsApp identity enough to link the web account by the same number?
2. Does the job detail data include shift, benefits and documents? F4 depends on it.
3. Do employers set screening questions? This affects F4.
4. Should interview slots come from employer calendars or be fixed by the employer per job? This affects F7.
5. Which WhatsApp BSP/API is used (Meta Cloud API directly, Gupshup, Interakt…)? Flows need an endpoint (data exchange) for dynamic dropdowns such as cities and jobs.
6. Template approval: alert and status messages need approved utility templates in all 6 languages.

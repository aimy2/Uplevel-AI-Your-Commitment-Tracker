# Syeda Aiman Mumtaz

# Uplevel AI — Project Plan

## Project goal

Build a personalized daily task and commitment tracker for Assignment 5, “Called It.” Each evening, the user creates a fresh list of predictions for tasks they intend to complete the next day. The app saves every task and result in Supabase, shows daily and overall progress, and offers a witty challenger for each task plus an optional local-only chatbot with separate conversation memory.

## Confirmed product decisions

- **App title:** Uplevel AI
- **Theme:** Original dark, game-like progression interface with levels and an AI companion; do not use copyrighted anime artwork, logos, or dialogue.
- **Daily workflow:** Create a new task list each evening for the next day. Do not automatically carry unfinished tasks forward; the user can add them again.
- **Task categories:** Exactly five: Mental, Physical, Side Skill, Religion, and Money. Every task has one category. Do not add estimated duration or extra categories.
- **Per-task AI challenger:** Generate one short, witty reason each task might not get done. This is separate from the chatbot and does not use the chatbot’s conversation history or personal summary.
- **Optional personal chatbot:** Keep chat disabled by default when the app uses a cloud AI API. Enable it only with `CHAT_PROVIDER=ollama`. Multiple chat threads and each thread's compact memory summary are saved in browser local storage, not Supabase; only the current thread's recent context is sent to the local backend and Ollama for inference. Users can start and delete chats on that device.
- **Anonymous leaderboard:** Users choose whether to share a weekly commitment score at signup and can change the preference later in Profile. Sharing is off by default. An optional alias is shown; if blank, assign a name such as `Upleveler 1`. Display the alias and percentage; task counts are informational only.
- **Leaderboard period:** Each seven-day leaderboard cycle runs from Friday evening to the following Friday evening at the configured app-local time. Its task due dates run Saturday through Friday. Score is completed tasks divided by all tasks in the cycle, including pending tasks; rank by percentage only and use alias order for ties. Task counts are informational, not a ranking advantage.
- **Persistence:** Store tasks, outcomes, profiles, reflections, and leaderboard records in Supabase. Store optional chat threads and summaries in the signed-in user's browser profile only; do not write chat content to Supabase or synchronize it between devices.
- **Daily reflection:** Generate and save one shared reflection each evening around Maghrib. Show the same reflection to all users, retain its archive, and animate through archived reflections at the top of the app every five minutes.

## Proposed stack

- **Frontend:** React with JavaScript or TypeScript, HTML, and CSS.
- **Backend:** Python FastAPI.
- **Database and authentication:** Supabase, accessed for application data through the backend and the Supabase Python package.
- **AI:** A backend provider setting supports the required AI API and optional local Ollama model. Keep provider keys and Supabase service credentials in the backend `.env` file only.

## Local Docker development

- Docker Compose builds and runs the FastAPI backend and the React frontend, served as static files by unprivileged Nginx.
- Supply backend secrets from the untracked `backend/.env`; supply frontend build-time Supabase URL and public anon key from `frontend/.env.local`. Never bake backend service-role or AI API keys into the frontend image.
- Keep Supabase hosted. Keep Ollama on the host machine and point the backend container to it with `host.docker.internal`.
- Use `docker compose --env-file frontend/.env.local up --build` from the project root; the frontend is at `http://localhost:5173`, and the API is at `http://localhost:8000`.
- Use `docker compose down` to stop and remove the application containers. This local setup does not deploy the app or turn off Docker Desktop.
- `.dockerignore` excludes environment files, local dependency folders, and generated build output from Docker build contexts.

## Database plan

All persistent application data will be in Supabase. The exact schema and constraints will be defined in `table.sql`.

### `predictions` — required assignment table

Include the assignment fields:

- `id`: generated primary key
- `prediction`: non-empty task/prediction text
- `confidence`: integer constrained to 50–100
- `check_date`: date the user intends to complete the task
- `outcome`: `pending`, `right`, or `wrong`, defaulting to `pending`
- `ai_challenge`: nullable or empty text for the per-task challenge
- `created_at`: automatically populated timestamp
- `task_category`: required category constrained to Mental, Physical, Side Skill, Religion, or Money
- `user_id`: owner of the task, linked to the authenticated Supabase user

The UI labels outcomes as **Pending**, **Done**, and **Not done**; the backend stores those as `pending`, `right`, and `wrong` respectively to match the assignment. Marking a task updates its database row so daily records and scores persist.

### Additional Supabase tables

- **`profiles`:** User display name and preferences.
- **`daily_reflections`:** Globally shared reflection text, date, author/source when verifiable, and whether it is an original AI-generated reflection. Retain old rows for the archive.
- **`weekly_leaderboard`:** One aggregate record per user and Friday-evening-to-Friday-evening cycle: completed count, total task count, and completion percentage. Include pending tasks in the denominator. RLS exposes a participant's own history and exposes their alias/score to others only while sharing is enabled.

Enable row-level security and grant the backend service role the access required by the assignment. Store weekly aggregates, not public task-level data. The backend must scope user-specific operations to the authenticated user; never expose the service-role key to the frontend.

## Security plan

- **Authentication and identity:** Require a verified Supabase-authenticated user for every private task, profile, history, and chat request. Derive the user ID from the verified access token, never from a caller-supplied `user_id`.
- **Authorization and isolation:** Enforce ownership on every read, update, and delete. Add Supabase row-level security policies for user-owned rows as defense in depth; ensure shared daily reflections are readable by all signed-in users but writable only by the trusted generation path. Return not-found responses for records outside the caller’s access, without disclosing another user’s data.
- **Database credentials:** Keep Supabase URL and keys in backend environment variables. Never bundle service-role credentials in frontend code. Prefer user-scoped access for user requests; if the backend uses the service role, apply explicit verified-user ownership filters in every query because the service role bypasses RLS. Restrict service-role use to trusted backend operations.
- **Input and output handling:** Validate request schemas, field lengths, allowed categories/outcomes, dates, and confidence on the backend. Use the Supabase client’s parameterized operations rather than constructing SQL from user input. Render user and AI text as text, not trusted HTML.
- **AI and chatbot privacy:** Send only the minimum task context to the cloud API. Chat is off by default and must only call locally running Ollama when explicitly enabled; it must never fall back to the cloud API. Keep chat transcripts and summaries in browser storage only, and never persist their content on the backend or in Supabase. Keep API keys server-side, set reasonable request timeouts and input limits, and do not expose provider error details or secrets in API responses. Keep each user's local chats isolated by account and thread.
- **Web/API protections:** Restrict CORS to the actual frontend origin, use HTTPS in deployment, avoid logging tokens or private chat/task content, and return generic client-facing errors while logging actionable server-side diagnostics without secrets. Add rate limits to authentication-sensitive, chat, and AI-backed routes before public deployment.
- **Scheduled reflection safety:** Make daily generation idempotent with a unique date constraint. Only the trusted scheduler/backend can create or modify global reflections; never accept arbitrary public writes to the shared archive.
- **Release hygiene:** Keep `.env` out of source control and the submission zip; provide `.env.example` with variable names only. Hide credentials and personal data in screenshots, and review dependencies and deployment configuration before release.

## Backend plan

Use FastAPI and the Supabase Python package. Validate input and return clear errors, including confidence outside 50–100 and IDs that do not exist.

### Required assignment routes

| Method | Route | Behavior |
| --- | --- | --- |
| `POST` | `/predictions` | Save a next-day task and its selected category; request a per-task AI challenge. Save the task even if the AI request fails. |
| `GET` | `/predictions` | Return the signed-in user’s predictions, newest first. |
| `PATCH` | `/predictions/{id}` | Set a pending prediction’s outcome to `right` or `wrong`. |
| `DELETE` | `/predictions/{id}` | Delete the user’s prediction and return a clear not-found error when appropriate. |
| `GET` | `/stats` | Return `total`, `pending`, `right`, `wrong`, `accuracy`, and `average_confidence`; handle no completed predictions without crashing. |

### Additional routes

- Daily history and per-day commitment data for the history view and graph.
- Chat-status endpoint and chat history/message endpoints that are enabled only for local Ollama chat.
- Profile retrieval/update as needed.
- Shared daily reflection retrieval and archive endpoints.
- Current weekly leaderboard and the signed-in user's private weekly-summary history.

For accuracy and average confidence, use completed predictions only, following the assignment example. A daily commitment point is calculated from resolved tasks for that date; pending tasks are excluded.

## AI plan

### Per-task challenger

- On task creation, send the task text, category, confidence, and due date to the selected backend AI provider.
- Ask for one brief, witty, constructive reason the task might not get completed.
- Store the response in that prediction’s `ai_challenge` field and display it below the task.
- If the provider is unavailable or returns an error, still save and return the task with a clear empty/unavailable challenge state. Do not make task creation fail because of the AI.
- Keep this prompt and feature independent from chatbot messages and chatbot memory.

### Optional personal chatbot and memory

- Disable chatbot UI by default. When explicitly enabled with `CHAT_PROVIDER=ollama`, provide a chat list with create, switch, and per-chat delete actions.
- Save each chat's transcript and compact memory summary in browser local storage, keyed by signed-in user and chat ID. Do not read, write, or delete legacy Supabase chat rows; leave existing rows untouched.
- Send only the active chat's compact summary and recent turns to the authenticated local backend for Ollama inference. Do not persist message or summary content on the backend or in Supabase.
- Periodically summarize useful conversation and habit context and return it to the browser for that chat's local storage. Keep each chat's memory separate from every other chat and from the per-task challenger.
- If browser storage is unavailable or malformed, show an explicit error rather than silently replacing the user's local chats.

### Provider configuration and Ollama bonus

- The required AI API call must originate from the backend, and its key must be stored in `.env`.
- Use the backend API provider for per-task challenges by default; keep `AI_PROVIDER=api` and the API key server-side. Ollama may be selected for local task-challenge testing, but does not replace the required API configuration.
- Keep chatbot availability separately controlled by `CHAT_PROVIDER=disabled|ollama`; default to `disabled`, and allow only local Ollama for chat.
- Ollama is optional; if implemented, use the assignment’s local model and endpoint, with `stream: false`.
- Test both providers with the same task and document a short comparison in the submission PDF if completing the bonus.

## Frontend plan

Build a responsive single-page application that calls the backend rather than querying Supabase tables directly.

- Show **Uplevel AI**, the user’s name, and a clear next-day planning view.
- Each evening, allow creation of a fresh task list dated for the following day.
- Provide a required category selector with only the five confirmed categories.
- Show each task’s text, confidence, date, category, outcome, and AI challenger response.
- Show **Done** and **Not done** actions only for pending tasks, plus a delete action.
- Include overall assignment stats and a daily commitment graph/history.
- Show the chat area only when the backend reports local Ollama chat enabled; load its transcripts and summaries only from browser storage, never from Supabase.
- Include leaderboard and profile screens. Sharing starts disabled; users can opt in/out and edit their anonymous alias.
- Show the shared daily reflection in an animated top banner, rotating through saved archive entries every five minutes.
- Show loading and error states for backend and AI failures.

## Daily reflection scheduling

- Generate at most one new shared reflection per day around the configured Maghrib time; make generation idempotent so retries do not create duplicates.
- Save each reflection to Supabase and use the same current reflection for every user.
- Rotate the visible archive item every five minutes without generating a new reflection each time.
- Use verified sources for attributed quotations. Label AI-written text as an original reflection and do not invent philosopher/book attributions.
- Exact Maghrib timing depends on location and date. Configure the deployment’s timezone and prayer-time source before implementing the scheduler.

## Anonymous leaderboard and weekly reset

- Signup offers an optional anonymous alias and an opt-in checkbox for weekly score sharing. New accounts default to sharing off.
- Blank aliases use a database-generated sequence such as `Upleveler 1`; aliases and sharing preference are editable in Profile.
- Show only opted-in aliases and weekly completion percentages. A task count may be shown as context but never affects ranking. Never expose tasks, categories, chat, email, or real account details.
- Aggregate completed and all tasks (including pending) into one Supabase row per user/week. Use a Friday boundary key for each Friday-evening-to-following-Friday-evening cycle, whose due dates run Saturday through Friday. Recalculate when a task is inserted, marked, or deleted.
- Begin each leaderboard week Friday evening using the configured timezone and reset time. Rank by completed/total task percentage only; resolve ties by alias, not task volume. Keep daily task history private and show users their own prior weekly summaries.

## Implementation and verification phases

1. **Database:** Write `table.sql`, create the required tables, add constraints and permissions, insert three sample predictions, and select them back.
2. **Backend CRUD and stats:** Implement all required routes; verify persistence, ordering, validation errors, not-found behavior, and empty-finished-prediction stats.
3. **Frontend assignment requirements:** Connect the page to the backend; add and update tasks; verify saved data remains after restarting the backend.
4. **Required AI challenger:** Generate and save a challenge per task; verify a provider failure does not prevent task creation.
5. **Personal features:** Add user profiles, category-based task views, daily history and graph, optional Ollama-only chatbot, and replaceable personal memory.
6. **Shared reflection:** Add global daily generation, archive storage, and five-minute banner rotation.
7. **Leaderboard:** Add optional anonymous sharing, aliases, weekly aggregate records, Friday-evening rollover, and private personal weekly history.
8. **Security verification:** Test unauthenticated access, cross-user record access attempts, ownership checks on updates/deletes, RLS behavior, opt-out hiding, CORS restrictions, input limits, and that secrets are absent from frontend assets, logs, screenshots, and the submission.
9. **Automated regression coverage:** Add and run tests for backend validation, task CRUD and ownership, stats/history, AI provider behavior and failure handling, optional local chat and memory, profile/privacy, weekly boundaries and percentage ranking, reflection security/idempotence, and key frontend flows. Add database-specific integration checks when a test Supabase project is available.
10. **Local verification and submission:** Run the complete test suites, manually exercise the Supabase-backed workflow, capture the required screenshots, remove secrets and development-only folders from the zip, and check the final submission contents.

## Deferred next stage: deployment

Docker Compose is for local development and testing only; it is not production deployment configuration. After the user has run the app, reviewed the behavior, and approved deployment, plan and implement:

- Select hosting for the React frontend and FastAPI backend; confirm the target provider and cost limits first.
- Configure production Supabase URL/keys, AI API key (for per-task challenges only), exact CORS origin, HTTPS, timezone/reset time, and scheduler secret in the host's secret manager.
- Keep `CHAT_PROVIDER=disabled` in cloud deployment; local Ollama chat is for local development only.
- Apply and verify the Supabase schema/migration, Auth redirect URLs, and production RLS policies.
- Configure the daily reflection scheduler, health checks, safe logging, rate limits, backups, and rollback steps.
- Run production smoke/security checks without exposing secrets, then record the deployment URL and operating instructions.

## Assignment outputs and evidence

The final submission should be a zip named `YourName_Assignment5.zip` containing:

- Backend and frontend source code.
- `requirements.txt` for Python dependencies.
- `table.sql` containing the Problem 1 SQL, including table creation, constraints/defaults, RLS and service-role permissions, three sample inserts, and a select query.
- `.env.example` with variable names only; do not include `.env`, API keys, or Supabase secrets.
- One PDF with the student’s name, theme, inputs, outputs, and screenshots for each problem.

Capture evidence for:

- **Problem 1:** Supabase table and SQL results, including the three sample rows.
- **Problem 2:** Backend API input/output, including a clear error for invalid confidence.
- **Problem 3:** App displaying the same Supabase-backed tasks, outcomes, and score section.
- **Problem 4:** A saved per-task AI challenge displayed in the app.
- **Required final dataset screenshot:** At least five Supabase rows, including at least three finished tasks, and the matching app view.
- **Leaderboard:** Anonymous weekly ranking and profile opt-in/opt-out control, with only consenting aliases and aggregate scores visible.
- **Ollama bonus only:** Ollama answering in the terminal, the app showing its local-model reply, and a short comparison of API and Ollama responses.

Before creating the zip, remove `.env`, virtual environment folders, and `node_modules`; ensure every screenshot hides keys and secrets; and confirm the app can be explained and demonstrated.

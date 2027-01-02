# Uplevel AI

A personal daily quest tracker. Plan tomorrow's tasks, record whether you kept each promise, and review your commitment over time. Opt in to share your anonymous weekly score on the leaderboard, compare it with other participants, and reflect on your consistency; your tasks and real identity stay private. The per-task AI challenger and the separate, memory-enabled chat partner have different prompts and never share conversation context.

## Live deployment

[Open Uplevel AI](https://uplevel-web.kindwater-16ff05a8.eastus.azurecontainerapps.io/)

This demo is hosted on Azure Container Apps using limited Azure free-trial credits. If the credits expire and the subscription is not upgraded, the deployment will stop running and this link will no longer work.

## Screenshots

### Sign-up and privacy

![Uplevel AI sign-in screen](./screenshots/signup.png)

### Daily quests and AI challenger

![Daily quests page with task challenges and progress](./screenshots/daily-quests.png)

### Anonymous leaderboard

![Weekly anonymous leaderboard and private archive](./screenshots/leaderboard.png)

### Local Ollama chatbot

![Local chatbot and its device-only memory](./screenshots/local-ollama-chat.png)

## Stack

- React + Vite frontend.
- FastAPI backend using the Supabase Python package.
- Supabase Auth and Postgres for account, task, reflection, and leaderboard data; AI chat is stored in the browser only.
- Backend-configured AI API, with optional Ollama support.

## AI by version

- **Local chatbot:** Set `CHAT_PROVIDER=ollama` to run the separate chatbot and its memory summaries through Ollama on your computer, using `gemma4:e4b`. Ollama must be running locally. Chat history and summaries stay in that browser's local storage.
- **Deployed app:** The per-task AI challenger calls the Google Gemini API from the backend. The chatbot is disabled in the hosted version (`CHAT_PROVIDER=disabled`); it does not run Ollama or send chatbot messages to Google.

## 1. Set up Supabase

1. Create a Supabase project.
2. Run the SQL in `table.sql` in the Supabase SQL Editor. It creates the assignment `predictions` table, supporting profile/reflection/weekly-summary tables, constraints, indexes, RLS policies, aggregate triggers/RPCs, and three sample predictions.
3. In Supabase Auth settings, enable email/password sign-in and configure the local frontend URL (`http://localhost:5173`) as an allowed redirect URL.
4. Copy the project URL, public anon key, and service-role/secret key from the project's API settings. The service-role key is for the backend only; never put it in frontend environment variables.

The three SQL sample rows have no owner because SQL Editor seed data is not associated with a signed-in user. They demonstrate Problem 1 and do not appear in a user's private app. Tasks created through the app receive the authenticated user's ID and are isolated from all other accounts.

Chat tables from earlier versions, if already present, are left untouched with their old rows. The current app no longer reads or writes them; new chats and summaries are stored only in the user's browser.

## 2. Configure and run the backend

Use Python 3.10 or newer. From the project folder in PowerShell:

```powershell
Copy-Item backend\.env.example backend\.env
py -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Fill in `backend\.env`:

```text
SUPABASE_URL=your-project-url
SUPABASE_ANON_KEY=your-public-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-server-only-service-role-key
AI_PROVIDER=api
CHAT_PROVIDER=ollama
AI_API_KEY=your-own-provider-key
AI_API_URL=https://generativelanguage.googleapis.com/v1beta/openai/chat/completions
AI_MODEL=gemini-3.5-flash-lite
OLLAMA_URL=http://localhost:11434
OLLAMA_MODEL=gemma4:e4b
FRONTEND_ORIGIN=http://localhost:5173
APP_TIMEZONE=Asia/Karachi
WEEK_RESET_TIME=18:00
SCHEDULER_SECRET=choose-a-long-random-secret
```

Start the API:

```powershell
backend\.venv\Scripts\python.exe -m uvicorn main:app --app-dir backend --reload
```

The API health check is `http://localhost:8000/health`; interactive API documentation is at `http://localhost:8000/docs`.

Run backend regression tests from the backend folder:

```powershell
Set-Location backend
.\.venv\Scripts\python.exe -m unittest discover -s . -p "test_*.py" -v
```

With `AI_PROVIDER=api`, per-task challenges use the Google Gemini OpenAI-compatible endpoint and `AI_API_KEY`; the key stays in the backend environment. `CHAT_PROVIDER=ollama` separately enables local chatbot replies and memory summaries through Ollama, using `OLLAMA_MODEL` (here, `gemma4:e4b`). Ollama must be running at `OLLAMA_URL` for chat. Challenges are generated only for tasks created through the app, not SQL sample rows. Keep `CHAT_PROVIDER=disabled` for cloud deployment. Chat failures are reported while the submitted user message remains saved.

## 3. Configure and run the frontend

From the project folder:

```powershell
Copy-Item frontend\.env.example frontend\.env.local
Set-Location frontend
npm install
npm run dev
```

Set `VITE_SUPABASE_URL` to the Supabase project root URL (for example, `https://<project-ref>.supabase.co`), without `/rest/v1`, and set `VITE_SUPABASE_ANON_KEY` to the public anon key. Supabase's client adds the Auth and REST paths itself. Set `VITE_API_URL` to `http://localhost:8000`. The anon key is intentionally public and is used for Supabase Auth and user-scoped backend requests. Task, profile, and reflection data use the backend; chat sessions and memory remain in browser storage, with context sent to the local backend only for Ollama inference.

Open the Vite URL, create an account, and confirm your email if Supabase email confirmation is enabled. All private API requests carry the user's Supabase access token. The backend verifies that token and derives the record owner from it; it ignores client-supplied owner IDs. User data queries use that user's token and Supabase RLS. The server-only service key is reserved for the trusted daily-reflection scheduler.

If signup requires email confirmation, the auth screen can resend the signup confirmation email. A successful signup counts as the first send; up to two sends are available per email address in a page session when signing in to an existing unconfirmed account. Supabase still enforces its own email rate limits.

Run frontend regression tests and the production build from the frontend folder:

```powershell
npm test
npm run build
```

## Run locally with Docker

Start Docker Desktop, configure `backend\.env` and `frontend\.env.local` as described above, then run this from the project folder:

```powershell
docker compose --env-file frontend/.env.local up --build
```

Open the frontend at `http://localhost:5173`. The API is available at `http://localhost:8000` and its health check is `http://localhost:8000/health`. Compose builds the React frontend and FastAPI backend; Supabase remains hosted, and optional Ollama chat uses the Ollama server running on the host computer. The backend container connects to it through `host.docker.internal`.

Stop and remove the app containers with:

```powershell
docker compose down
```

This does not turn off Docker Desktop. The frontend Supabase URL and anon key are build-time configuration; never put the backend service-role key or AI API key in frontend variables.

## Deploy and update on Azure Container Apps

The app is deployed as separate frontend and API containers, with images stored in Azure Container Registry (ACR). The API uses Supabase and the configured AI provider; the frontend is served over HTTPS. Container Apps assigns public hostnames, so this README intentionally does not include a deployment URL. Query Azure for the current hostname instead.

These commands build and update existing Container Apps. Replace the placeholders with your Azure resource names and Supabase public project values. The ACR pull identity, Container Apps ingress, backend environment variables, and secrets must already be configured. Keep `SUPABASE_SERVICE_ROLE_KEY`, `AI_API_KEY`, and `SCHEDULER_SECRET` in the backend's Azure secret store or Key Vault references; never pass them to the frontend build.

Use an authenticated Azure CLI session (`az login`), Docker, and permission to push to the ACR and update both Container Apps.

For a frontend-only change, rebuild, push, and update only the frontend image; the API image does not need to be redeployed unless backend code or API configuration also changed.

```powershell
$resourceGroup = "<resource-group>"
$acrName = "<container-registry>"
$apiApp = "<api-container-app>"
$webApp = "<frontend-container-app>"
$imageTag = (git rev-parse --short HEAD)
$acrLoginServer = az acr show --name $acrName --resource-group $resourceGroup --query loginServer --output tsv
$apiFqdn = az containerapp show --name $apiApp --resource-group $resourceGroup --query properties.configuration.ingress.fqdn --output tsv
$webFqdn = az containerapp show --name $webApp --resource-group $resourceGroup --query properties.configuration.ingress.fqdn --output tsv
$apiUrl = "https://$apiFqdn"
$webOrigin = "https://$webFqdn"

az acr login --name $acrName

docker build --file backend/Dockerfile --tag "$acrLoginServer/uplevel-api:$imageTag" .
docker push "$acrLoginServer/uplevel-api:$imageTag"
az containerapp update --name $apiApp --resource-group $resourceGroup --image "$acrLoginServer/uplevel-api:$imageTag"

docker build --file frontend/Dockerfile --tag "$acrLoginServer/uplevel-web:$imageTag" `
  --build-arg "VITE_SUPABASE_URL=<supabase-project-url>" `
  --build-arg "VITE_SUPABASE_ANON_KEY=<public-anon-key>" `
  --build-arg "VITE_API_URL=$apiUrl" .
docker push "$acrLoginServer/uplevel-web:$imageTag"
az containerapp update --name $webApp --resource-group $resourceGroup --image "$acrLoginServer/uplevel-web:$imageTag"

az containerapp update --name $apiApp --resource-group $resourceGroup --set-env-vars "FRONTEND_ORIGIN=$webOrigin"
```

The Supabase anon key is public and is embedded in the frontend build. Do not use frontend build arguments for private keys. After updating, check the API health endpoint and inspect the current hostnames or logs:

```powershell
Invoke-RestMethod -Uri "$apiUrl/health"
az containerapp logs show --name $apiApp --resource-group $resourceGroup --follow
```

Use a previously tested image tag with `az containerapp update --image` to roll back. Daily reflections are generated only after a trusted scheduler is configured to call the internal generation endpoint; the scheduler is not part of these image-build commands.

## Features

- Daily next-day task lists with exactly five categories: Mental, Physical, Side Skill, Religion, and Money.
- The planning date switches at 18:00 in `APP_TIMEZONE`; the previous date's tasks remain available beside it for completion check-ins.
- Confidence from 50% to 100%, persistent pending/done/not-done outcomes, per-task AI challenges, and deletion.
- Overall stats, daily history, commitment graph, category performance, and a weekly anonymous leaderboard.
- Leaderboard sharing is optional and off by default. Users choose an alias at signup and can change it or disable sharing later in Profile. Blank aliases receive an automatically assigned name such as `Upleveler 1`.
- The leaderboard shows only opted-in aliases and completion percentages. Task counts are contextual only and do not affect rank. It never exposes task descriptions, categories, chat, email, or account IDs. Weekly records are compact one-row-per-user summaries; daily records remain private.
- An optional multi-chat partner, shown only when `CHAT_PROVIDER=ollama`. Each conversation and compact memory summary is saved in browser local storage, separately per chat and per signed-in account on that device. Chat text is sent to the local backend and Ollama for replies, not to Supabase; chats do not sync across devices. New chats can be created and deleted from the chat list.
- Shared daily original reflection archive, rotating in the banner every five minutes.
- Optional local Ollama provider.

To generate the shared daily reflection, configure a trusted scheduler to call `POST /internal/reflections/generate` once around Maghrib in `APP_TIMEZONE`, sending the `SCHEDULER_SECRET` in the `X-Scheduler-Secret` header. The database's unique reflection date and backend checks make retries idempotent. The endpoint returns today's existing reflection if it has already been generated. Without a scheduler, the archive remains empty until one is configured.

Each leaderboard cycle runs from Friday evening at `WEEK_RESET_TIME` to the following Friday evening in `APP_TIMEZONE` (defaults: Asia/Karachi, 18:00); its task due dates run Saturday through Friday. Set the reset time to match local Maghrib as closely as desired. Weekly completion is completed tasks divided by all tasks in the cycle, including pending tasks. Users are ranked by percentage only; task volume does not improve ranking, and ties are resolved by alias. Supabase recalculates a user's single weekly summary when their tasks change.

## Security notes

- Never commit `.env` files or share service-role/API keys. The frontend contains only the public Supabase anon key.
- Private endpoints require a valid Supabase access token and scope database operations to its verified user.
- RLS policies protect user-owned rows for authenticated Supabase access. User API routes use the authenticated user's token; the backend service role bypasses RLS and is reserved for trusted scheduler operations.
- CORS defaults to the local frontend origin; set `FRONTEND_ORIGIN` to the exact deployed origin(s).
- The API sets anti-sniffing, clickjacking, referrer, and browser-permission response headers. Host the frontend and API over HTTPS.
- Use HTTPS in deployment. Configure rate limits, secret rotation, Auth redirect URLs, and the scheduler secret before public deployment.
- Leaderboard participation is opt-in. RLS lets participants see their own weekly records while other signed-in users can read only opted-in scores and aliases.
- Chat is disabled by default. When enabled, it uses local Ollama. Conversation history and summaries stay in this browser's local storage and are not encrypted by the app; anyone with access to that browser profile can access them. Existing chat rows from an older version are not automatically removed.
- Render task and model text as text; do not treat it as trusted HTML.
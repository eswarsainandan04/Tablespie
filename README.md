<div align="center">
  <img src="frontend/public/Logo.png" alt="Tablespie Logo" width="220" />
  <h1>Tablespie — AI-Powered Table Extraction Platform</h1>
  <p>
    Extract clean, structured HTML, CSV, and JSON tables from scanned PDFs, invoices, handwritten sheets, and complex multi-page documents — powered by a two-stage <strong>ONNX Layout Gate + Vision-Language Model</strong> pipeline.
  </p>

  <p>
    <a href="https://tablespie.vercel.app/">
      <img src="https://img.shields.io/badge/Live%20Demo-tablespie.vercel.app-FACC15?style=for-the-badge&logo=vercel&logoColor=0F172A" alt="Live Demo" />
    </a>
    <a href="https://github.com/eswarsainandan04/Tablespie">
      <img src="https://img.shields.io/badge/GitHub-Tablespie-0F172A?style=for-the-badge&logo=github&logoColor=FFFFFF" alt="GitHub Repository" />
    </a>
  </p>

  <p>
    <strong>Live App:</strong> <a href="https://tablespie.vercel.app/">https://tablespie.vercel.app/</a> &nbsp;|&nbsp;
    <strong>Repository:</strong> <a href="https://github.com/eswarsainandan04/Tablespie">https://github.com/eswarsainandan04/Tablespie</a>
  </p>
</div>

---

## Screenshots

### Workspace & Drag-and-Drop Queue
![Tablespie Dashboard](screenshots/dashboard.png)

### Complex Table Extraction & Multi-Format Export (`HTML` / `CSV` / `JSON`)
![Tablespie Extraction Results](screenshots/result.png)

### Developer API Keys & Usage Analytics
<table>
  <tr>
    <td width="50%" align="center">
      <strong>API Key Management (<code>sk_XXXXXX</code>)</strong><br/><br/>
      <img src="screenshots/api_key.png" alt="API Key Management" />
    </td>
    <td width="50%" align="center">
      <strong>Usage KPIs & Chart.js Analytics</strong><br/><br/>
      <img src="screenshots/usage.png" alt="Usage Metrics" />
    </td>
  </tr>
</table>

### Interactive API Documentation (`/docs`)
![Tablespie API Documentation](screenshots/docs.png)

---

## 1. Problem Statement

Extracting tables from real-world PDFs and document scans usually runs into four simple but expensive problems:

1. **Wasted AI Tokens on Non-Table Pages:** Sending every page of a 20-page PDF to a Vision-Language Model wastes money and time on cover pages, plain text, and blank sheets.
2. **Broken Complex & Scanned Tables:** Standard PDF text parsers fail on scanned documents, borderless tables, handwritten notes, and merged headers (`rowspan` / `colspan`).
3. **Unnecessary Cloud File Storage:** Saving every uploaded file into cloud buckets (like S3) adds cost, cleanup work, and privacy concerns.
4. **Hard to Integrate for Developers:** Raw extraction scripts rarely include login sessions, developer API keys, live progress streaming, or instant `CSV` / `JSON` downloads.

---

## 2. Solution We Provide

Tablespie solves these with a smart two-step vision pipeline and stateless file handling:

- **Tokens Saved via Local ONNX Gate:** Every page first runs locally through `pp_doclayout_plus_L.onnx`. If a page has **0 tables**, the VLM is skipped completely — cutting token cost and speeding up batch jobs.
- **Tight Table Cropping:** Instead of sending noisy full pages to the AI, Tablespie crops **only the detected table boxes** in memory so the VLM stays accurate and prompts stay small.
- **Handles Complex & Handwritten Tables:** Preserves nested `rowspan` / `colspan` headers in clean semantic HTML (`<table>`), filters out accidental diagrams with BeautifulSoup validation, and exports directly to **HTML**, **CSV**, and **JSON**.
- **Zero Cloud Storage Needed:** Selected files stay in the user's **browser RAM** until extraction starts, stream directly into an isolated temp folder on the server, and delete immediately after completion.
- **Production Developer Platform:** Includes JWT auth, SHA-256 hashed `sk_` API keys, real-time NDJSON progress streaming (`streaming_response=true`), usage charts, and copy-paste API docs.

---

## 3. Tech Stack & System Diagram

### Core Stack

<p>
  <img src="https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python" />
  <img src="https://img.shields.io/badge/LangChain-1C3C3C?style=for-the-badge&logo=langchain&logoColor=white" alt="LangChain" />
  <img src="https://img.shields.io/badge/ONNX_Runtime-005CED?style=for-the-badge&logo=onnx&logoColor=white" alt="ONNX Runtime" />
  <img src="https://img.shields.io/badge/z--ai%2Fglm--5.3--flash-2D2D2D?style=for-the-badge&logo=zdotai&logoColor=white" alt="Z.ai glm-5.3-flash" />
  <img src="https://img.shields.io/badge/Next.js-000000?style=for-the-badge&logo=nextdotjs&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Chart.js-FF6384?style=for-the-badge&logo=chartdotjs&logoColor=white" alt="Chart.js" />
  <img src="https://img.shields.io/badge/MySQL-4479A1?style=for-the-badge&logo=mysql&logoColor=white" alt="MySQL" />
  <img src="https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker" />
  <img src="https://img.shields.io/badge/AWS_EC2-232F3E?style=for-the-badge&logo=amazonaws&logoColor=white" alt="AWS EC2" />
  <img src="https://img.shields.io/badge/Nginx-009639?style=for-the-badge&logo=nginx&logoColor=white" alt="Nginx" />
  <img src="https://img.shields.io/badge/Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Vercel" />
  <img src="https://img.shields.io/badge/Railway-0B0D0E?style=for-the-badge&logo=railway&logoColor=white" alt="Railway" />
</p>

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js, React, TypeScript, Tailwind CSS, Lucide Icons, Chart.js (`react-chartjs-2`) |
| **Backend API & Auth** | Python, FastAPI, Uvicorn, Pydantic, PyJWT, bcrypt, Cryptography |
| **AI & Orchestration** | LangChain Core (`RunnableLambda`, `RunnableBranch`), ONNX Runtime (`pp_doclayout_plus_L.onnx`), Z.ai VLM (`z-ai/glm-5.3-flash`), `pypdfium2`, Pillow, NumPy, BeautifulSoup4 |
| **Database & Cloud** | MySQL (`PyMySQL`), Docker, AWS EC2 + Nginx + systemd, Railway, Vercel |

### System Architecture

```mermaid
flowchart LR
    subgraph Client["Frontend (Next.js + React + Tailwind CSS)"]
        UI["Dashboard / API Keys / Docs UI"]
        Charts["Chart.js Usage & KPI Views"]
        Converters["HTML -> CSV / JSON Utils"]
    end

    subgraph API["Backend API (FastAPI + Uvicorn)"]
        Auth["Auth & API Key Guard (PyJWT + bcrypt + SHA-256)"]
        Routes["v1 Routers (/extract, /progress, /keys, /metrics)"]
    end

    subgraph Orchestrator["LangChain Orchestration & AI"]
        LCEL["LangChain Runnable Pipeline"]
        PDF["pypdfium2 + Pillow"]
        ONNX["ONNX Runtime (pp_doclayout_plus_L.onnx)"]
        VLM["Table Extractor Agent (z-ai/glm-5.3-flash)"]
        BS4["BeautifulSoup4 Validator"]
    end

    subgraph Storage["Persistence & Runtime Logs"]
        MySQL["MySQL (users, tasks, extraction, api_keys)"]
        Logs["Token & Output Logs (llm_tokens.csv, vlm_output_logs.log)"]
    end

    UI -->|"Bearer JWT / X-API-Key + Multipart Files"| Routes
    Routes --> Auth
    Auth --> Routes
    Routes -->|"Invoke Workflow / Stream NDJSON"| LCEL
    LCEL --> PDF --> ONNX --> VLM --> BS4
    BS4 --> MySQL
    VLM --> Logs
    Routes --> MySQL
    MySQL -->|"Metrics & Keys"| Charts
```

---

## 4. LangChain Workflow Architecture (`orchestrator/flow.py`)

The extraction pipeline is composed with `langchain_core.runnables` (`RunnableLambda`, `RunnableBranch`, and `RunnablePassthrough`) inside `build_workflow()`. It loops page-by-page using database-backed state until all files and pages are completed or an error stops the run.

```mermaid
flowchart TD
    Start(["Input Files + task_id / user_id"]) --> FileInit["file_initiator_runnable (Initialize tasks row & file metadata in MySQL)"]
    FileInit --> DecisionRouter["decision_router_runnable (Inspect MySQL tasks row for next pending file & page)"]

    DecisionRouter --> CheckPending{"is_processing_required?"}
    CheckPending -- "No (All pages completed)" --> Done(["Return final WorkflowState & MySQL snapshot"])

    CheckPending -- "Yes (Next file_id + target_page_no)" --> ImageSep["image_seperator_runnable (Render PDF page via pypdfium2 or load image)"]
    ImageSep --> TableDetect["table_detector_runnable (Run pp_doclayout_plus_L.onnx + NMS box filtering)"]

    TableDetect --> HasTables{"_has_detected_tables? (table_detected == true)"}

    HasTables -- "False (0 tables found - VLM skipped, completed_pages incremented)" --> Passthrough["RunnablePassthrough()"]
    Passthrough --> DecisionRouter

    HasTables -- "True (1+ tables detected)" --> ImageCrop["image_cropper_runnable (Crop detected bounding boxes + 10px padding in memory)"]
    ImageCrop --> TableExtract["table_extractor_runnable (Call VLM API, write llm_tokens.csv & vlm_output_logs.log)"]

    TableExtract --> CheckErr{"pipeline_error?"}
    CheckErr -- "Yes" --> StopErr(["Stop loop & return partial/error state"])
    CheckErr -- "No" --> Validate["validate_result_runnable (Filter empty tables via BeautifulSoup, save to MySQL extraction & increment progress)"]
    Validate --> DecisionRouter
```

---

## 5. Local Running Guide (Backend & Frontend)

### Prerequisites
- **Python** & **Node.js** + `npm`
- **MySQL** server (local or managed)
- Vision-Language Model API credentials (`BASE_URL`, `API_KEY`, `VLM_MODEL`)
- ONNX model file downloaded from the [v1.0.0 Release](https://github.com/eswarsainandan04/Tablespie/releases/tag/v1.0.0) into `backend/storage/models/pp_doclayout_plus_L.onnx`

### Step 1: Run the Backend (`FastAPI`)

1. Navigate to the backend directory and create a Python virtual environment:
   ```powershell
   cd backend
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```
   *(On macOS/Linux, activate with `source .venv/bin/activate`.)*

2. Configure `backend/.env` with your database, JWT, ONNX, and VLM settings:
   ```env
   API_KEY=your_vlm_api_key
   BASE_URL=https://your-vlm-provider-endpoint/v1
   VLM_MODEL=your_vlm_model_name

   DATABASE_URL=mysql://user:password@localhost:3306/tablespie

   JWT_SECRET_KEY=replace_with_a_strong_secret
   JWT_ALGORITHM=HS256
   ACCESS_TOKEN_EXPIRE_MINUTES=60
   REFRESH_TOKEN_EXPIRE_DAYS=7

   DEFAULT_THRESHOLD=0.4
   ONNX_MODEL_PATH=storage/models/pp_doclayout_plus_L.onnx
   ONNX_INPUT_SIZE=800
   TABLE_CLASS_ID=8
   ORT_PROVIDERS=CPUExecutionProvider
   ORT_ENABLE_CPU_MEM_ARENA=0
   ORT_ENABLE_MEM_PATTERN=0
   ORT_INTRA_OP_NUM_THREADS=1
   ORT_INTER_OP_NUM_THREADS=1
   NMS_IOU_THRESHOLD=0.45
   NMS_CONTAINMENT_THRESHOLD=0.45
   ```

3. Initialize the MySQL tables (`users`, `tasks`, `extraction`, `api_keys`):
   ```powershell
   python init_db.py
   ```

4. Start the FastAPI server:
   ```powershell
   uvicorn main:app --host 0.0.0.0 --port 8000 --reload
   ```
   - Health check: `http://localhost:8000/health`
   - Swagger API docs: `http://localhost:8000/docs`

### Step 2: Run the Frontend (`Next.js`)

1. Open a new terminal in `frontend/` and install dependencies:
   ```powershell
   cd frontend
   npm install
   ```

2. Configure `frontend/.env.local`:
   ```env
   NEXT_PUBLIC_BACKEND_BASE_URL=http://localhost:8000
   ```

3. Start the Next.js development server:
   ```powershell
   npm run dev
   ```
   - Open `http://localhost:3000` in your browser.

### Option B: Run Both with Docker Compose

From the repository root:
```powershell
docker compose -f docker-deployment.yml up --build
```
- Backend runs on `http://localhost:8000` using [backend/Dockerfile](backend/Dockerfile).
- Frontend runs on `http://localhost:3000` using [frontend/Dockerfile](frontend/Dockerfile).

---

## 6. Backend Architecture & API Reference

### Backend Directory Structure

```text
backend/
├── main.py                                  # FastAPI app entrypoint, CORS middleware, /health
├── init_db.py                               # Initializes users, tasks, extraction, and api_keys MySQL tables
├── requirements.txt                         # Pinned Python dependencies
├── Dockerfile                               # Python venv container build for Railway/Docker
├── .dockerignore
├── api/
│   ├── router.py                            # Wires public auth, JWT-protected, and JWT/API-Key routers under /api/v1
│   └── endpoints/v1/
│       ├── login.py                         # /signup, /login, /refresh, /profile
│       ├── api_keys.py                      # /keys, /create_key, /update_key, /delete_key
│       ├── metrics.py                       # /metrics (KPIs + chart time series)
│       ├── extraction.py                    # /extract (sync JSON or NDJSON streaming + temp file cleanup)
│       └── progress.py                      # /progress/{task_id} (live page & file completion tracking)
├── orchestrator/
│   ├── flow.py                              # LangChain Runnable workflow (build_workflow, run_workflow)
│   ├── agent/
│   │   ├── table_extractor_agent.py         # OpenAI-compatible VLM client + token & output logging
│   │   └── prompt/instructions.txt          # System rules enforcing strict <table> HTML + rowspan/colspan
│   ├── services/
│   │   ├── file_inititator.py               # Validates PDFs/images, counts pages, registers task in MySQL
│   │   ├── decison_router.py                # Queries task progress & selects next pending file/page
│   │   ├── image_seperator.py               # Renders single PDF page or normalizes image to RGB
│   │   ├── table_detector.py                # Runs PP-DocLayout-L ONNX inference & NMS post-processing
│   │   ├── image_croper.py                  # Crops detected bounding boxes in memory with padding
│   │   └── validate_result.py               # Filters empty tables via BeautifulSoup & persists extracted HTML
│   └── tokens/
│       ├── llm_tokens.csv                   # Per-task VLM token usage log
│       └── vlm_output_logs.log              # Raw VLM response log
├── services/
│   ├── database.py                          # MySQL schema DDL, connections, and all SQL queries
│   ├── auth.py                              # Password hashing (bcrypt), JWT issue/verify, X-API-Key verification
│   ├── key_management.py                    # sk_XXXXXX key generation, SHA-256 hashing, CRUD & last_used updates
│   └── utilize_metrics.py                   # Period filtering (weeks, months, years) & KPI aggregation
└── storage/
    └── models/pp_doclayout_plus_L.onnx      # Local ONNX table layout detection model
```

### MySQL Data Model (`services/database.py`)
- **`users`**: Stores registered accounts (`user_id`, `name`, `email`, bcrypt `password_hash`).
- **`tasks`**: Tracks each extraction job (`task_id`, `user_id`, `total_files`, `total_pages`, `completed_pages`, `files_info` JSON, `time_taken`).
- **`extraction`**: Stores validated HTML tables and bounding boxes per task/file/page (`task_id`, `user_id`, `file_id`, `page_number`, `bbox`, `html_table`).
- **`api_keys`**: Stores developer keys (`key_id`, `user_id`, `name`, `key_prefix` `sk_XXXXXX`, unique SHA-256 `key_hash`, `is_active`, `expires_at`, `last_used_at`).

### Available Backend API Calls

All `/api/v1/*` routes are registered in [backend/api/router.py](backend/api/router.py); `/health` is exposed at the root in [backend/main.py](backend/main.py).

| Method | Endpoint | Auth | Source File | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | [main.py](backend/main.py) | Container/load-balancer health check (`{"status": "ok"}`). |
| `POST` | `/api/v1/signup` | Public | [login.py](backend/api/endpoints/v1/login.py) | Create a user account and return access + refresh JWTs. |
| `POST` | `/api/v1/login` | Public | [login.py](backend/api/endpoints/v1/login.py) | Authenticate email/password and return access + refresh JWTs. |
| `POST` | `/api/v1/refresh` | Refresh Token | [login.py](backend/api/endpoints/v1/login.py) | Issue a new access token from `refresh_token` body or `Authorization: Bearer`. |
| `POST` | `/api/v1/profile` | Refresh Token | [login.py](backend/api/endpoints/v1/login.py) | Resolve user profile details from a valid refresh token. |
| `GET` | `/api/v1/keys` | Bearer JWT | [api_keys.py](backend/api/endpoints/v1/api_keys.py) | List the authenticated user's API keys (masked prefixes, status, expiration, `last_used_at`). |
| `POST` | `/api/v1/create_key` | Bearer JWT | [api_keys.py](backend/api/endpoints/v1/api_keys.py) | Generate a new `sk_XXXXXX...` key (raw secret returned once; SHA-256 hash stored). |
| `PATCH` | `/api/v1/update_key` | Bearer JWT | [api_keys.py](backend/api/endpoints/v1/api_keys.py) | Rename an API key, update `expires_at` / `no_expiration`, or toggle `is_active`. |
| `DELETE` | `/api/v1/delete_key` | Bearer JWT | [api_keys.py](backend/api/endpoints/v1/api_keys.py) | Delete an API key via `key_id` query param or JSON body. |
| `GET` | `/api/v1/metrics` | Bearer JWT | [metrics.py](backend/api/endpoints/v1/metrics.py) | Fetch KPIs (tables, pages, files, success rate, avg latency) & task series (`period=weeks\|months\|years`). |
| `POST` | `/api/v1/extract` | Bearer JWT or `X-API-Key` | [extraction.py](backend/api/endpoints/v1/extraction.py) | Upload multipart `files` (PDF/images) and return JSON summary + tables, or NDJSON stream when `streaming_response=true`. Updates `time_taken` and API key `last_used_at`. |
| `GET` | `/api/v1/progress/{task_id}` | Bearer JWT or `X-API-Key` | [progress.py](backend/api/endpoints/v1/progress.py) | Retrieve live page-by-page and file-by-file progress for a running or completed task. |

---

## 7. Frontend Architecture

### Frontend Directory Structure

```text
frontend/
├── next.config.ts                           # Next.js + Turbopack Tailwind CSS config
├── package.json                             # Dependencies (Next.js, React, Chart.js, Lucide)
├── Dockerfile                               # Multi-stage Node container build
├── .dockerignore
├── public/                                  # Static assets (Logo.png, tab_logo.png, demo video, format icons)
└── src/
    ├── app/
    │   ├── layout.tsx                       # Root metadata, smooth scroll config, tab_logo.png favicon
    │   ├── globals.css                      # Global theme styles and background grid
    │   ├── page.tsx                         # "/" route -> hydrates in browser and renders Dashboard
    │   ├── api-keys/page.tsx                # "/api-keys" route -> renders ApiManagement
    │   └── docs/page.tsx                    # "/docs" route -> renders Documentation
    ├── components/
    │   ├── navbar.tsx                       # Top navigation bar (Home, API, Docs, user profile/logout)
    │   ├── dashboard.tsx                    # Landing hero/video, RAM file queue, extraction trigger & footer
    │   ├── authentication.tsx               # Login / Signup modal wired to /api/v1/login & /signup
    │   ├── resultview.tsx                   # Streaming progress tracker, interactive HTML table preview & export
    │   ├── apimanagement.tsx                # Tabbed API Keys manager + Chart.js Usage KPIs & line chart
    │   └── documentation.tsx                # Interactive developer API reference (cURL, Python, Java, C++, Shell)
    ├── hooks/
    │   ├── auth.ts                          # Session state, localStorage token persistence & /refresh flow
    │   ├── extraction.ts                    # Browser RAM queue & NDJSON stream consumer for POST /api/v1/extract
    │   ├── getresults.ts                    # Backend error parsing & HTML->CSV/JSON matrix transformation
    │   ├── keymanager.ts                    # CRUD hook calling /keys, /create_key, /update_key, /delete_key
    │   └── getmetrics.ts                    # Fetches /metrics with timezone offset & weeks/months/years filter
    └── utils/
        ├── html_to_csv.ts                   # Parses HTML <table> (including rowspan/colspan) to CSV + download helper
        └── html_to_json.ts                  # Converts extracted HTML tables into structured JSON strings
```

### Client Data Flow
1. **Browser RAM File Staging (`hooks/extraction.ts` + `components/dashboard.tsx`):** Selected PDF/image `File` objects stay exclusively in React state (`QueuedFileItem[]`) without pre-uploading to any server folder or bucket.
2. **NDJSON Stream Handling (`hooks/extraction.ts`):** When the user clicks extract, files are posted as `multipart/form-data` to `POST /api/v1/extract?streaming_response=true` with the user's Bearer JWT. The hook reads the response `ReadableStream` line-by-line to update `progress_percent` and per-file page completion in real time until the final `"successful"` or `"Partially Successful"` payload arrives.
3. **Inspection & Export (`components/resultview.tsx` + `utils/html_to_csv.ts` + `utils/html_to_json.ts`):** Extracted `<table>` HTML is rendered interactively per file/page alongside one-click downloads as **HTML**, **CSV** (handling `rowspan`/`colspan` grids accurately), or **JSON**.
4. **API Keys & Telemetry (`components/apimanagement.tsx` + `hooks/keymanager.ts` + `hooks/getmetrics.ts`):** Authenticated users create/rename/delete `sk_XXXXXX` API keys (displayed once in a copy modal) and switch to the **Usage** tab to inspect extraction KPIs and Chart.js time-series graphs across `weeks`, `months`, and `years`.

---

## Author

**T. Eswar Sai Nandan**  
- Email: [eswarsainandan04@gmail.com](mailto:eswarsainandan04@gmail.com)
- LinkedIn: [linkedin.com/in/tummapala-eswar-sai-nandan](https://www.linkedin.com/in/tummapala-eswar-sai-nandan)
- GitHub: [github.com/eswarsainandan04/Tablespie](https://github.com/eswarsainandan04/Tablespie)

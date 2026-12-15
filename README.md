# Tablespie — AI-Powered Table Extraction Platform

Tablespie is a full-stack document table extraction platform built with **FastAPI**, **LangChain**, **ONNX Runtime**, **Vision-Language Models (VLMs)**, **MySQL**, and **Next.js**. It detects table regions locally on each page, crops only valid table bounding boxes, extracts complex HTML tables (including merged `rowspan` / `colspan` cells) via VLM, streams live progress over NDJSON, and exposes both a web workspace and a developer REST API protected by JWT sessions and API keys.

---

## 1. Problem Statement

Extracting tabular data from real-world PDFs and document images introduces four recurring engineering bottlenecks:

1. **High VLM Token Cost & Latency on Non-Table Pages**
   Sending entire documents page-by-page to a Vision-Language Model wastes input tokens, latency, and API budget on cover sheets, narrative paragraphs, charts, and blank pages that contain zero tables.
2. **Broken Parsing on Complex & Scanned Layouts**
   Rule-based PDF text parsers struggle with scanned PDFs, skewed/noisy images, borderless tables, multi-line cells, handwritten tables, and nested headers with merged cells (`rowspan` and `colspan`).
3. **Unnecessary Cloud Object Storage Overhead**
   Pre-staging uploaded files to permanent cloud storage buckets (such as S3) increases infrastructure cost, adds cleanup complexity, and leaves sensitive documents persisted longer than needed.
4. **Lack of End-to-End Developer & Production Controls**
   Standalone extraction scripts do not provide user authentication, developer API keys, streaming page-level progress updates, utilization telemetry, or instant multi-format downloads (`HTML`, `CSV`, `JSON`).

---

## 2. Solution We Provide

Tablespie addresses each bottleneck using a two-stage hybrid vision pipeline and stateless file handling:

- **Tokens Saved via Local ONNX Layout Gate:** Every PDF page is rendered in memory via `pypdfium2` (`144 DPI`) and inspected locally by `pp_doclayout_plus_L.onnx` (`onnxruntime` + NMS filtering). Pages with `0` detected tables bypass cropping and VLM inference completely while still updating page progress—dramatically reducing VLM token usage and latency.
- **Tight Bounding-Box Cropping for Higher Accuracy:** When tables are found, `image_cropper` crops only the detected table regions (with `10 px` padding) in memory using Pillow. The VLM receives focused table crops instead of cluttered full-page context.
- **Complex Table Structure Extraction:** `table_extractor_agent` uses structured VLM prompting (`orchestrator/agent/prompt/instructions.txt`) to transcribe visible text into clean semantic HTML (`<table>`, `<tr>`, `<th>`, `<td>`) while preserving `rowspan` and `colspan` attributes. Diagrams or flowcharts accidentally cropped are filtered out when the VLM returns `<table></table>` and `validate_result` verifies non-empty table cells with BeautifulSoup.
- **Browser RAM Staging & Zero Permanent File Storage:** Files selected in the UI remain in browser RAM until extraction begins, stream in `1 MB` chunks into an isolated temporary request directory during `POST /api/v1/extract`, and are deleted immediately upon completion or failure.
- **Developer-Ready Platform:** Includes JWT authentication, `sk_XXXXXX` prefixed SHA-256 hashed API keys (`X-API-Key`), optional expiration handling, live `streaming_response=true` NDJSON streaming, usage analytics (`KPIs` + Chart.js daily/monthly trends), and interactive API documentation.

---

## 3. Tech Stack & System Diagram

| Layer | Technologies |
| :--- | :--- |
| **Frontend UI** | Next.js `16.5.1`, React `19.3.1`, TypeScript `^5`, Tailwind CSS `4.3.3` (`@tailwindcss/turbopack`), Lucide React `^1.89.0`, Chart.js `^4.6.3`, `react-chartjs-2` `^6.0.0` |
| **Backend API & Auth** | Python `3.12`, FastAPI `0.134.0`, Uvicorn `0.41.0`, Pydantic `2.14.4`, PyJWT `2.10.1`, `bcrypt` `5.0.0`, `cryptography` `43.0.0`, `python-multipart` `0.0.22` |
| **AI & Orchestration** | `langchain-core` `1.6.1` (`RunnableLambda`, `RunnableBranch`), `onnxruntime` `1.26.0` (`pp_doclayout_plus_L.onnx`), `pypdfium2` `4.30.0`, Pillow `13.0.0`, NumPy `2.3.5`, BeautifulSoup4 `4.12.3`, OpenAI-compatible VLM API (`requests` `2.34.2`) |
| **Database & Deployment** | MySQL (`PyMySQL` `1.2.0`), Docker (`backend/Dockerfile`, `frontend/Dockerfile`), `docker-deployment.yml`, Railway (Backend), Vercel (Frontend) |

```mermaid
flowchart LR
    subgraph Client["Frontend (Next.js 16 + React 19 + Tailwind v4)"]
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
        VLM["Table Extractor Agent (VLM API)"]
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

    CheckPending -- "Yes (Next file_id + target_page_no)" --> ImageSep["image_seperator_runnable (Render PDF page at 144 DPI via pypdfium2 or load image)"]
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
- **Python 3.12**
- **Node.js 20+** and `npm`
- **MySQL** server (local or managed)
- Vision-Language Model API credentials (`BASE_URL`, `API_KEY`, `VLM_MODEL`)
- ONNX model file downloaded from the [v1.0.0 Release](https://github.com/eswarsainandan04/Tablespie/releases/tag/v1.0.0) into `backend/storage/models/pp_doclayout_plus_L.onnx`

### Step 1: Run the Backend (`FastAPI`)

1. Navigate to the backend directory and create a Python 3.12 virtual environment:
   ```powershell
   cd c:\Table_extraction\backend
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

   ONNX_MODEL_PATH=storage/models/pp_doclayout_plus_L.onnx
   ONNX_INPUT_SIZE=800
   TABLE_CLASS_ID=2
   DEFAULT_THRESHOLD=0.5
   ORT_PROVIDERS=CPUExecutionProvider
   ORT_ENABLE_CPU_MEM_ARENA=1
   ORT_ENABLE_MEM_PATTERN=1
   ORT_INTRA_OP_NUM_THREADS=2
   ORT_INTER_OP_NUM_THREADS=1
   NMS_IOU_THRESHOLD=0.45
   NMS_CONTAINMENT_THRESHOLD=0.8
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
   cd c:\Table_extraction\frontend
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

From the repository root (`c:\Table_extraction`):
```powershell
docker compose -f docker-deployment.yml up --build
```
- Backend runs on `http://localhost:8000` using [backend/Dockerfile](file:///c:/Table_extraction/backend/Dockerfile).
- Frontend runs on `http://localhost:3000` using [frontend/Dockerfile](file:///c:/Table_extraction/frontend/Dockerfile).

---

## 6. Backend Architecture & API Reference

### Backend Directory Structure

```text
backend/
├── main.py                                  # FastAPI app entrypoint, CORS middleware, /health
├── init_db.py                               # Initializes users, tasks, extraction, and api_keys MySQL tables
├── requirements.txt                         # Pinned Python 3.12 dependencies
├── Dockerfile                               # Python 3.12-slim venv container build for Railway/Docker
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
│   │   ├── image_seperator.py               # Renders single PDF page (144 DPI) or normalizes image to RGB
│   │   ├── table_detector.py                # Runs PP-DocLayout-L ONNX inference & NMS post-processing
│   │   ├── image_croper.py                  # Crops detected bounding boxes in memory with padding
│   │   └── validate_result.py               # Filters empty tables via BeautifulSoup & persists extracted HTML
│   └── tokens/
│       ├── llm_tokens.csv                   # Per-task VLM token usage log
│       └── vlm_output_logs.log              # Raw VLM response log
├── services/
│   ├── database.py                          # MySQL schema DDL, pooled/SSL connections, and all SQL queries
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

All `/api/v1/*` routes are registered in [backend/api/router.py](file:///c:/Table_extraction/backend/api/router.py); `/health` is exposed at the root in [backend/main.py](file:///c:/Table_extraction/backend/main.py).

| Method | Endpoint | Auth | Source File | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | [main.py](file:///c:/Table_extraction/backend/main.py) | Container/load-balancer health check (`{"status": "ok"}`). |
| `POST` | `/api/v1/signup` | Public | [login.py](file:///c:/Table_extraction/backend/api/endpoints/v1/login.py) | Create a user account and return access + refresh JWTs. |
| `POST` | `/api/v1/login` | Public | [login.py](file:///c:/Table_extraction/backend/api/endpoints/v1/login.py) | Authenticate email/password and return access + refresh JWTs. |
| `POST` | `/api/v1/refresh` | Refresh Token | [login.py](file:///c:/Table_extraction/backend/api/endpoints/v1/login.py) | Issue a new access token from `refresh_token` body or `Authorization: Bearer`. |
| `POST` | `/api/v1/profile` | Refresh Token | [login.py](file:///c:/Table_extraction/backend/api/endpoints/v1/login.py) | Resolve user profile details from a valid refresh token. |
| `GET` | `/api/v1/keys` | Bearer JWT | [api_keys.py](file:///c:/Table_extraction/backend/api/endpoints/v1/api_keys.py) | List the authenticated user's API keys (masked prefixes, status, expiration, `last_used_at`). |
| `POST` | `/api/v1/create_key` | Bearer JWT | [api_keys.py](file:///c:/Table_extraction/backend/api/endpoints/v1/api_keys.py) | Generate a new `sk_XXXXXX...` key (raw secret returned once; SHA-256 hash stored). |
| `PATCH` | `/api/v1/update_key` | Bearer JWT | [api_keys.py](file:///c:/Table_extraction/backend/api/endpoints/v1/api_keys.py) | Rename an API key, update `expires_at` / `no_expiration`, or toggle `is_active`. |
| `DELETE` | `/api/v1/delete_key` | Bearer JWT | [api_keys.py](file:///c:/Table_extraction/backend/api/endpoints/v1/api_keys.py) | Delete an API key via `key_id` query param or JSON body. |
| `GET` | `/api/v1/metrics` | Bearer JWT | [metrics.py](file:///c:/Table_extraction/backend/api/endpoints/v1/metrics.py) | Fetch KPIs (tables, pages, files, success rate, avg latency) & task series (`period=weeks\|months\|years`). |
| `POST` | `/api/v1/extract` | Bearer JWT or `X-API-Key` | [extraction.py](file:///c:/Table_extraction/backend/api/endpoints/v1/extraction.py) | Upload multipart `files` (PDF/images) and return JSON summary + tables, or NDJSON stream when `streaming_response=true`. Updates `time_taken` and API key `last_used_at`. |
| `GET` | `/api/v1/progress/{task_id}` | Bearer JWT or `X-API-Key` | [progress.py](file:///c:/Table_extraction/backend/api/endpoints/v1/progress.py) | Retrieve live page-by-page and file-by-file progress for a running or completed task. |

---

## 7. Frontend Architecture

### Frontend Directory Structure

```text
frontend/
├── next.config.ts                           # Next.js 16 + Turbopack Tailwind CSS config
├── package.json                             # Dependencies (Next 16.5.1, React 19.3.1, Chart.js, Lucide)
├── Dockerfile                               # Multi-stage Node 20-alpine container build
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

"""MySQL database service managing connections, schema initialization, and task queries."""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime
import json
import os
from pathlib import Path
import ssl
import sys
from threading import Lock
from typing import Iterator
from urllib.parse import unquote, urlparse

# pyrefly: ignore[missing-import]
from dotenv import load_dotenv
# pyrefly: ignore[missing-import]
import pymysql

PROJECT_ROOT = Path(__file__).resolve().parents[1]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

ENV_PATH = PROJECT_ROOT / ".env"

_INIT_LOCK = Lock()
_INITIALIZED_URLS: set[str] = set()

CREATE_TASKS_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS tasks (
    task_id VARCHAR(64) PRIMARY KEY,
    total_files INT NOT NULL DEFAULT 0,
    total_pages INT NOT NULL DEFAULT 0,
    completed_pages INT NOT NULL DEFAULT 0,
    files_info LONGTEXT NOT NULL,
    result LONGTEXT NOT NULL,
    time_taken DOUBLE NULL DEFAULT NULL
);
"""

CREATE_USERS_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS users (
    user_id VARCHAR(36) PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
"""

CREATE_EXTRACTION_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS extraction (
    user_id VARCHAR(36) NOT NULL,
    task_id VARCHAR(64) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (task_id),
    KEY idx_extraction_user_id (user_id),
    CONSTRAINT fk_extraction_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
    CONSTRAINT fk_extraction_task FOREIGN KEY (task_id) REFERENCES tasks(task_id) ON DELETE CASCADE
);
"""

CREATE_API_KEYS_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS api_keys (
    key_id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    name VARCHAR(120) NOT NULL,
    key_prefix VARCHAR(16) NOT NULL,
    key_hash VARCHAR(64) NOT NULL UNIQUE,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    expires_at TIMESTAMP NULL DEFAULT NULL,
    last_used_at TIMESTAMP NULL DEFAULT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY idx_api_keys_user_id (user_id),
    CONSTRAINT fk_api_keys_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
);
"""


def get_database_url(
    database_url: str | None = None,
    env_path: Path | str = ENV_PATH,
) -> str:
    """Resolve DATABASE_URL from argument, environment, or .env."""
    if database_url and database_url.strip():
        return database_url.strip()

    resolved_env = Path(env_path).resolve()
    load_dotenv(resolved_env, override=False)

    raw_url = os.getenv("DATABASE_URL", "").strip()
    if not raw_url:
        raise ValueError(
            f"Missing required environment variable DATABASE_URL in {resolved_env}"
        )
    return raw_url


def _build_connect_kwargs(database_url: str) -> dict:
    """Parse a mysql:// connection URL into PyMySQL keyword arguments."""
    parsed = urlparse(database_url)
    if not parsed.scheme.startswith("mysql"):
        raise ValueError(
            f"Unsupported DATABASE_URL scheme '{parsed.scheme}'. Expected mysql://."
        )

    host = parsed.hostname or "localhost"
    port = parsed.port or 3306
    user = unquote(parsed.username or "")
    password = unquote(parsed.password or "")
    database = parsed.path.lstrip("/")
    if not database:
        raise ValueError("DATABASE_URL must include a database name.")

    kwargs: dict = {
        "host": host,
        "port": port,
        "user": user,
        "password": password,
        "database": database,
        "charset": "utf8mb4",
        "connect_timeout": 15,
        "autocommit": False,
    }

    # Managed cloud MySQL / TiDB Cloud requires TLS on remote connections.
    if host not in {"localhost", "127.0.0.1", "::1"}:
        kwargs["ssl"] = ssl.create_default_context()

    return kwargs


SYSTEM_DATABASES = {
    "sys",
    "mysql",
    "information_schema",
    "performance_schema",
}


def init_db(
    database_url: str | None = None,
    env_path: Path | str = ENV_PATH,
) -> str:
    """Ensure the target database and application tables exist in MySQL."""
    resolved_url = get_database_url(database_url=database_url, env_path=env_path)
    connect_kwargs = _build_connect_kwargs(resolved_url)
    db_name = connect_kwargs["database"]

    if db_name.lower() in SYSTEM_DATABASES:
        raise ValueError(
            f"Cannot create application tables in MySQL system database '{db_name}'. "
            "Use a user database such as 'test' or 'tablespie' in DATABASE_URL."
        )

    bootstrap_kwargs = {k: v for k, v in connect_kwargs.items() if k != "database"}
    bootstrap_conn = pymysql.connect(**bootstrap_kwargs)
    try:
        with bootstrap_conn.cursor() as cursor:
            safe_db = db_name.replace("`", "``")
            cursor.execute(f"CREATE DATABASE IF NOT EXISTS `{safe_db}`")
        bootstrap_conn.commit()
    finally:
        bootstrap_conn.close()

    conn = pymysql.connect(**connect_kwargs)
    try:
        with conn.cursor() as cursor:
            cursor.execute(CREATE_TASKS_TABLE_SQL)
            cursor.execute(
                """
                SELECT COUNT(*)
                FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = 'tasks'
                  AND COLUMN_NAME = 'time_taken'
                """
            )
            has_time_taken = int((cursor.fetchone() or (0,))[0]) > 0
            if not has_time_taken:
                cursor.execute(
                    "ALTER TABLE tasks ADD COLUMN time_taken DOUBLE NULL DEFAULT NULL"
                )
            cursor.execute(CREATE_USERS_TABLE_SQL)
            cursor.execute(CREATE_EXTRACTION_TABLE_SQL)
            cursor.execute(CREATE_API_KEYS_TABLE_SQL)
        conn.commit()
    finally:
        conn.close()

    with _INIT_LOCK:
        _INITIALIZED_URLS.add(resolved_url)
    return resolved_url


def ensure_initialized(database_url: str | None = None) -> str:
    """Lazily initialize the database tables once per resolved DATABASE_URL."""
    resolved_url = get_database_url(database_url=database_url)
    with _INIT_LOCK:
        already_done = resolved_url in _INITIALIZED_URLS
    if not already_done:
        init_db(database_url=resolved_url)
    return resolved_url


@contextmanager
def get_connection(
    database_url: str | None = None,
    *,
    ensure_schema: bool = False,
) -> Iterator[pymysql.connections.Connection]:
    """Open and yield a PyMySQL connection, committing or rolling back cleanly."""
    resolved_url = (
        ensure_initialized(database_url)
        if ensure_schema
        else get_database_url(database_url)
    )
    conn = pymysql.connect(**_build_connect_kwargs(resolved_url))
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _insert_extraction_row(
    cursor: pymysql.cursors.Cursor,
    user_id: str,
    task_id: str,
) -> None:
    """Insert a (user_id, task_id) row into the extraction table using an open cursor."""
    cleaned_user_id = user_id.strip()
    cleaned_task_id = task_id.strip()
    if not cleaned_user_id:
        raise ValueError("user_id must not be empty.")
    if not cleaned_task_id:
        raise ValueError("task_id must not be empty.")
    cursor.execute(
        """
        INSERT INTO extraction (
            user_id,
            task_id
        ) VALUES (%s, %s)
        """,
        (cleaned_user_id, cleaned_task_id),
    )


def insert_extraction(
    user_id: str,
    task_id: str,
    database_url: str | None = None,
) -> None:
    """Insert a user_id and task_id record into the extraction table."""
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            _insert_extraction_row(cursor, user_id, task_id)


def get_extraction_by_task_id(
    task_id: str,
    database_url: str | None = None,
) -> dict | None:
    """Fetch an extraction record by task_id from MySQL."""
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT user_id, task_id, created_at, updated_at
                FROM extraction
                WHERE task_id = %s
                """,
                (task_id,),
            )
            row = cursor.fetchone()
    if row is None:
        return None
    return {
        "user_id": row[0],
        "task_id": row[1],
        "created_at": str(row[2]) if row[2] is not None else None,
        "updated_at": str(row[3]) if row[3] is not None else None,
    }


def insert_task(
    task_id: str,
    total_files: int,
    total_pages: int,
    completed_pages: int,
    files_info: list[dict],
    initial_result: list[dict],
    database_url: str | None = None,
    user_id: str | None = None,
) -> None:
    """Insert a newly initiated task row into MySQL and link it to user_id when provided."""
    if user_id is not None and not user_id.strip():
        raise ValueError("user_id must not be empty.")

    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO tasks (
                    task_id,
                    total_files,
                    total_pages,
                    completed_pages,
                    files_info,
                    result
                ) VALUES (%s, %s, %s, %s, %s, %s)
                """,
                (
                    task_id,
                    total_files,
                    total_pages,
                    completed_pages,
                    json.dumps(files_info),
                    json.dumps(initial_result),
                ),
            )
            if user_id is not None:
                _insert_extraction_row(cursor, user_id, task_id)


def get_task_routing_info(
    task_id: str,
    database_url: str | None = None,
) -> dict | None:
    """Fetch total_pages, completed_pages, and files_info for decison_router."""
    with get_connection(database_url) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT task_id, total_pages, completed_pages, files_info
                FROM tasks
                WHERE task_id = %s
                """,
                (task_id,),
            )
            row = cursor.fetchone()

    if row is None:
        return None

    return {
        "task_id": row[0],
        "total_pages": int(row[1] or 0),
        "completed_pages": int(row[2] or 0),
        "files_info": json.loads(row[3] or "[]"),
    }


def get_task_file_entry(
    task_id: str,
    file_id: str,
    database_url: str | None = None,
) -> dict:
    """Fetch a single file metadata dict from tasks.files_info."""
    with get_connection(database_url) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                "SELECT files_info FROM tasks WHERE task_id = %s",
                (task_id,),
            )
            row = cursor.fetchone()

    if row is None:
        raise ValueError(f"Task not found: {task_id}")

    files_info = json.loads(row[0] or "[]")
    for entry in files_info:
        if entry.get("file_id") == file_id:
            return entry

    raise ValueError(f"file_id '{file_id}' not found in task '{task_id}'.")


def increment_completed_pages(
    task_id: str,
    file_id: str,
    database_url: str | None = None,
) -> int:
    """Increment completed_pages for file_id and task_id when 0 tables are detected."""
    with get_connection(database_url) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT total_pages, completed_pages, files_info
                FROM tasks
                WHERE task_id = %s
                FOR UPDATE
                """,
                (task_id,),
            )
            row = cursor.fetchone()
            if row is None:
                raise ValueError(f"Task not found: {task_id}")

            total_pages, _, files_info_raw = row
            files_info = json.loads(files_info_raw or "[]")

            matched = False
            for entry in files_info:
                if entry.get("file_id") != file_id:
                    continue
                matched = True
                file_total = int(entry.get("no_pages", entry.get("total_pages", 0)))
                next_done = min(file_total, int(entry.get("completed_pages", 0)) + 1)
                entry["completed_pages"] = next_done
                if next_done >= file_total:
                    entry["is_completed"] = True
                break

            if not matched:
                raise ValueError(f"file_id '{file_id}' not found in task '{task_id}'.")

            task_completed = min(
                int(total_pages or 0),
                sum(int(item.get("completed_pages", 0)) for item in files_info),
            )
            cursor.execute(
                """
                UPDATE tasks
                SET completed_pages = %s, files_info = %s
                WHERE task_id = %s
                """,
                (task_completed, json.dumps(files_info), task_id),
            )
            return task_completed


def _normalize_result_list(result_raw: str | None, files_info: list[dict]) -> list[dict]:
    """Ensure tasks.result is a per-file list of {file_name, pages: [...]} entries."""
    parsed = json.loads(result_raw or "[]")
    if isinstance(parsed, list):
        result_list: list[dict] = [
            {
                "file_name": str(item.get("file_name", "")) if isinstance(item, dict) else "",
                "pages": (
                    item.get("pages")
                    if isinstance(item, dict) and isinstance(item.get("pages"), list)
                    else []
                ),
            }
            for item in parsed
        ]
    else:
        result_list = []

    while len(result_list) < len(files_info):
        item = files_info[len(result_list)]
        result_list.append(
            {
                "file_name": str(item.get("file_name", "")),
                "pages": [],
            }
        )

    for idx, item in enumerate(files_info):
        if not result_list[idx].get("file_name"):
            result_list[idx]["file_name"] = str(item.get("file_name", ""))
        if not isinstance(result_list[idx].get("pages"), list):
            result_list[idx]["pages"] = []

    return result_list


def save_page_tables_and_increment(
    task_id: str,
    file_id: str,
    valid_entries: list[dict],
    explicit_page_number: int | None = None,
    database_url: str | None = None,
) -> dict:
    """Append valid extracted tables to tasks.result and increment completed_pages."""
    with get_connection(database_url) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT total_pages, completed_pages, files_info, result
                FROM tasks
                WHERE task_id = %s
                FOR UPDATE
                """,
                (task_id,),
            )
            row = cursor.fetchone()
            if row is None:
                raise ValueError(f"Task not found: {task_id}")

            total_pages, _, files_info_raw, result_raw = row
            files_info = json.loads(files_info_raw or "[]")
            result_data = _normalize_result_list(result_raw, files_info)

            matched_idx = None
            matched_entry = None
            for idx, entry in enumerate(files_info):
                if entry.get("file_id") == file_id:
                    matched_idx = idx
                    matched_entry = entry
                    break

            if matched_entry is None or matched_idx is None:
                raise ValueError(f"file_id '{file_id}' not found in task '{task_id}'.")

            current_done = int(matched_entry.get("completed_pages", 0))
            file_total = int(
                matched_entry.get("no_pages", matched_entry.get("total_pages", 0))
            )
            page_number = int(explicit_page_number or (current_done + 1))

            if valid_entries:
                target_pages = result_data[matched_idx]["pages"]
                for entry in valid_entries:
                    target_pages.append(
                        {
                            "page_number": page_number,
                            "bbox": entry["bbox"],
                            "html_table": entry["html_table"],
                        }
                    )

            next_done = min(file_total, current_done + 1)
            matched_entry["completed_pages"] = next_done
            if next_done >= file_total:
                matched_entry["is_completed"] = True

            task_completed = min(
                int(total_pages or 0),
                sum(int(item.get("completed_pages", 0)) for item in files_info),
            )

            cursor.execute(
                """
                UPDATE tasks
                SET completed_pages = %s, files_info = %s, result = %s
                WHERE task_id = %s
                """,
                (
                    task_completed,
                    json.dumps(files_info),
                    json.dumps(result_data),
                    task_id,
                ),
            )

    return {
        "file_name": matched_entry.get("file_name", ""),
        "page_number": page_number,
        "completed_pages": task_completed,
    }


def fetch_task_progress(
    task_id: str,
    database_url: str | None = None,
) -> dict | None:
    """Read live page and per-file progress (without result) from MySQL."""
    with get_connection(database_url) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT total_files, total_pages, completed_pages, files_info
                FROM tasks
                WHERE task_id = %s
                """,
                (task_id,),
            )
            row = cursor.fetchone()

    if row is None:
        return None

    total_files = int(row[0] or 0)
    total_pages = int(row[1] or 0)
    completed_pages = int(row[2] or 0)
    files_info = json.loads(row[3] or "[]")
    progress_percent = (
        round(min((completed_pages / total_pages) * 100.0, 100.0), 1)
        if total_pages > 0
        else 0.0
    )

    files_progress = [
        {
            "file_name": item.get("file_name"),
            "file_type": item.get("file_type"),
            "total_pages": int(item.get("no_pages", item.get("total_pages", 0))),
            "completed_pages": int(item.get("completed_pages", 0)),
        }
        for item in files_info
    ]

    return {
        "total_files": total_files,
        "total_pages": total_pages,
        "completed_pages": completed_pages,
        "progress_percent": progress_percent,
        "files": files_progress,
    }


def fetch_task_result(
    task_id: str,
    database_url: str | None = None,
) -> dict | None:
    """Read full task metadata, files_info, and result from MySQL."""
    with get_connection(database_url) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT total_files, total_pages, completed_pages, files_info, result
                FROM tasks
                WHERE task_id = %s
                """,
                (task_id,),
            )
            row = cursor.fetchone()

    if row is None:
        return None

    return {
        "task_id": task_id,
        "total_files": int(row[0] or 0),
        "total_pages": int(row[1] or 0),
        "completed_pages": int(row[2] or 0),
        "files_info": json.loads(row[3] or "[]"),
        "result": json.loads(row[4] or "[]"),
    }


def _row_to_user_dict(row: tuple | None) -> dict | None:
    """Convert a users table row tuple into a dictionary."""
    if row is None:
        return None
    return {
        "user_id": row[0],
        "name": row[1],
        "email": row[2],
        "password": row[3],
        "created_at": str(row[4]) if row[4] is not None else None,
        "updated_at": str(row[5]) if row[5] is not None else None,
    }


def get_user_by_email(
    email: str,
    database_url: str | None = None,
) -> dict | None:
    """Fetch a user row by normalized email address from MySQL."""
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT user_id, name, email, password, created_at, updated_at
                FROM users
                WHERE email = %s
                """,
                (email.strip().lower(),),
            )
            row = cursor.fetchone()
    return _row_to_user_dict(row)


def get_user_by_id(
    user_id: str,
    database_url: str | None = None,
) -> dict | None:
    """Fetch a user row by user_id from MySQL."""
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT user_id, name, email, password, created_at, updated_at
                FROM users
                WHERE user_id = %s
                """,
                (user_id,),
            )
            row = cursor.fetchone()
    return _row_to_user_dict(row)


def create_user(
    user_id: str,
    name: str,
    email: str,
    password_hash: str,
    database_url: str | None = None,
) -> dict:
    """Insert a new user record into MySQL and return the created row."""
    normalized_email = email.strip().lower()
    cleaned_name = name.strip()
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO users (user_id, name, email, password)
                VALUES (%s, %s, %s, %s)
                """,
                (user_id, cleaned_name, normalized_email, password_hash),
            )

    created = get_user_by_id(user_id, database_url=database_url)
    if created is None:
        raise RuntimeError(f"Failed to retrieve created user '{user_id}'.")
    return created


_UNSET = object()


def _row_to_api_key_dict(row: tuple | None) -> dict | None:
    """Convert an api_keys table row tuple into a dictionary (without key_hash)."""
    if row is None:
        return None
    return {
        "key_id": row[0],
        "user_id": row[1],
        "name": row[2],
        "key_prefix": row[3],
        "is_active": bool(row[4]),
        "expires_at": str(row[5]) if row[5] is not None else None,
        "last_used_at": str(row[6]) if row[6] is not None else None,
        "created_at": str(row[7]) if row[7] is not None else None,
        "updated_at": str(row[8]) if row[8] is not None else None,
    }


def insert_api_key(
    key_id: str,
    user_id: str,
    name: str,
    key_prefix: str,
    key_hash: str,
    is_active: bool = True,
    expires_at: datetime | None = None,
    database_url: str | None = None,
) -> dict:
    """Insert a new API key record into MySQL and return the created metadata."""
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                INSERT INTO api_keys (
                    key_id,
                    user_id,
                    name,
                    key_prefix,
                    key_hash,
                    is_active,
                    expires_at
                ) VALUES (%s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    key_id,
                    user_id,
                    name,
                    key_prefix,
                    key_hash,
                    1 if is_active else 0,
                    expires_at,
                ),
            )

    created = get_api_key_by_id(key_id, user_id, database_url=database_url)
    if created is None:
        raise RuntimeError(f"Failed to retrieve created API key '{key_id}'.")
    return created


def get_api_key_by_id(
    key_id: str,
    user_id: str,
    database_url: str | None = None,
) -> dict | None:
    """Fetch a single API key row scoped by key_id and user_id."""
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT key_id, user_id, name, key_prefix, is_active,
                       expires_at, last_used_at, created_at, updated_at
                FROM api_keys
                WHERE key_id = %s AND user_id = %s
                """,
                (key_id, user_id),
            )
            row = cursor.fetchone()
    return _row_to_api_key_dict(row)


def get_api_key_by_hash(
    key_hash: str,
    database_url: str | None = None,
) -> dict | None:
    """Fetch an API key row by its SHA-256 key_hash."""
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT key_id, user_id, name, key_prefix, is_active,
                       expires_at, last_used_at, created_at, updated_at
                FROM api_keys
                WHERE key_hash = %s
                """,
                (key_hash,),
            )
            row = cursor.fetchone()
    return _row_to_api_key_dict(row)


def list_api_keys_by_user(
    user_id: str,
    database_url: str | None = None,
) -> list[dict]:
    """Return all API keys belonging to user_id ordered newest-first."""
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT key_id, user_id, name, key_prefix, is_active,
                       expires_at, last_used_at, created_at, updated_at
                FROM api_keys
                WHERE user_id = %s
                ORDER BY created_at DESC
                """,
                (user_id,),
            )
            rows = cursor.fetchall()
    return [
        item
        for row in rows
        if (item := _row_to_api_key_dict(row)) is not None
    ]


def update_api_key_record(
    key_id: str,
    user_id: str,
    *,
    name: str | object = _UNSET,
    is_active: bool | object = _UNSET,
    expires_at: datetime | None | object = _UNSET,
    database_url: str | None = None,
) -> dict | None:
    """Update mutable fields on an existing API key belonging to user_id."""
    assignments: list[str] = []
    params: list = []

    if name is not _UNSET:
        assignments.append("name = %s")
        params.append(name)
    if is_active is not _UNSET:
        assignments.append("is_active = %s")
        params.append(1 if is_active else 0)
    if expires_at is not _UNSET:
        assignments.append("expires_at = %s")
        params.append(expires_at)

    if assignments:
        params.extend([key_id, user_id])
        sql = (
            f"UPDATE api_keys SET {', '.join(assignments)} "
            "WHERE key_id = %s AND user_id = %s"
        )
        with get_connection(database_url, ensure_schema=True) as conn:
            with conn.cursor() as cursor:
                cursor.execute(sql, tuple(params))

    return get_api_key_by_id(key_id, user_id, database_url=database_url)


def delete_api_key_record(
    key_id: str,
    user_id: str,
    database_url: str | None = None,
) -> bool:
    """Delete an API key scoped by key_id and user_id; return True if a row was deleted."""
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            deleted = cursor.execute(
                "DELETE FROM api_keys WHERE key_id = %s AND user_id = %s",
                (key_id, user_id),
            )
    return int(deleted) > 0


def touch_api_key_last_used(
    key_id: str,
    database_url: str | None = None,
) -> None:
    """Update last_used_at timestamp for an API key without altering updated_at."""
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                UPDATE api_keys
                SET last_used_at = UTC_TIMESTAMP(), updated_at = updated_at
                WHERE key_id = %s
                """,
                (key_id,),
            )


def touch_api_key_last_used_by_hash(
    key_hash: str,
    database_url: str | None = None,
) -> None:
    """Update last_used_at timestamp for an API key matched by key_hash without altering updated_at."""
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                UPDATE api_keys
                SET last_used_at = UTC_TIMESTAMP(), updated_at = updated_at
                WHERE key_hash = %s
                """,
                (key_hash,),
            )


def verify_api_key_hash(
    key_hash: str,
    now_utc: datetime,
    database_url: str | None = None,
) -> str | None:
    """Verify an active, unexpired key_hash and return user_id if valid."""
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT user_id, is_active, expires_at
                FROM api_keys
                WHERE key_hash = %s
                """,
                (key_hash,),
            )
            row = cursor.fetchone()
            if row is None:
                return None

            user_id, is_active, expires_at = row
            if not bool(is_active):
                return None
            if expires_at is not None and expires_at <= now_utc:
                return None

            return str(user_id)


def update_task_time_taken(
    task_id: str,
    time_taken: float,
    database_url: str | None = None,
) -> None:
    """Persist total pipeline duration in seconds on tasks.time_taken."""
    rounded_duration = round(max(0.0, float(time_taken)), 2)
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                UPDATE tasks
                SET time_taken = %s
                WHERE task_id = %s
                """,
                (rounded_duration, task_id),
            )


def get_user_metrics_rows(
    user_id: str,
    since_utc: datetime,
    database_url: str | None = None,
) -> list[dict]:
    """Fetch all task metrics rows for user_id since since_utc in a single SQL query."""
    with get_connection(database_url, ensure_schema=True) as conn:
        with conn.cursor() as cursor:
            cursor.execute(
                """
                SELECT
                    e.task_id,
                    e.created_at,
                    t.total_files,
                    t.total_pages,
                    t.completed_pages,
                    t.result,
                    t.time_taken
                FROM extraction e
                INNER JOIN tasks t ON t.task_id = e.task_id
                WHERE e.user_id = %s
                  AND e.created_at >= %s
                ORDER BY e.created_at ASC
                """,
                (user_id, since_utc),
            )
            rows = cursor.fetchall()

    return [
        {
            "task_id": row[0],
            "created_at": row[1],
            "total_files": int(row[2] or 0),
            "total_pages": int(row[3] or 0),
            "completed_pages": int(row[4] or 0),
            "result": row[5],
            "time_taken": float(row[6]) if row[6] is not None else None,
        }
        for row in rows
    ]

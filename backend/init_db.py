"""Initialize the MySQL database configured in .env and create required tables."""

from __future__ import annotations

from services.database import (
    CREATE_API_KEYS_TABLE_SQL,
    CREATE_EXTRACTION_TABLE_SQL,
    CREATE_TASKS_TABLE_SQL,
    CREATE_USERS_TABLE_SQL,
    get_database_url,
    init_db,
)

__all__ = [
    "CREATE_API_KEYS_TABLE_SQL",
    "CREATE_EXTRACTION_TABLE_SQL",
    "CREATE_TASKS_TABLE_SQL",
    "CREATE_USERS_TABLE_SQL",
    "get_database_url",
    "init_db",
]

if __name__ == "__main__":
    init_db()
    print("MySQL tasks, users, extraction, and api_keys tables initialized successfully.")

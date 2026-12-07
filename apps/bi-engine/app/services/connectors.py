from abc import ABC, abstractmethod
from typing import Any, Dict, List, Optional
import sqlite3
import httpx
import polars as pl
from sqlalchemy import create_engine, inspect, text


class BaseDataConnector(ABC):
    """Abstract connector interface for external databases and APIs."""

    @abstractmethod
    def test_connection(self) -> Dict[str, Any]:
        pass

    @abstractmethod
    def list_tables(self) -> List[str]:
        pass

    @abstractmethod
    def preview_table(self, table_name: str, limit: int = 100) -> pl.DataFrame:
        pass


class SQLAlchemyConnector(BaseDataConnector):
    def __init__(self, connection_url: str, engine_type: str):
        self.connection_url = connection_url
        self.engine_type = engine_type

    def test_connection(self) -> Dict[str, Any]:
        try:
            engine = create_engine(self.connection_url, pool_pre_ping=True)
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            engine.dispose()
            return {"ok": True, "engine": self.engine_type, "message": "Connection successful"}
        except Exception as exc:
            return {"ok": False, "engine": self.engine_type, "message": str(exc)}

    def list_tables(self) -> List[str]:
        engine = create_engine(self.connection_url)
        try:
            insp = inspect(engine)
            return insp.get_table_names()
        finally:
            engine.dispose()

    def preview_table(self, table_name: str, limit: int = 100) -> pl.DataFrame:
        safe_table = "".join(c for c in table_name if c.isalnum() or c in ("_", "."))
        engine = create_engine(self.connection_url)
        try:
            with engine.connect() as conn:
                res = conn.execute(text(f"SELECT * FROM {safe_table} LIMIT :lim"), {"lim": limit})
                rows = [dict(r._mapping) for r in res]
                return pl.DataFrame(rows) if rows else pl.DataFrame()
        finally:
            engine.dispose()


class SQLiteConnector(BaseDataConnector):
    def __init__(self, db_path: str):
        self.db_path = db_path

    def test_connection(self) -> Dict[str, Any]:
        try:
            con = sqlite3.connect(self.db_path)
            con.execute("SELECT 1")
            con.close()
            return {"ok": True, "engine": "sqlite", "message": "SQLite connection successful"}
        except Exception as exc:
            return {"ok": False, "engine": "sqlite", "message": str(exc)}

    def list_tables(self) -> List[str]:
        con = sqlite3.connect(self.db_path)
        try:
            cur = con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
            return [r[0] for r in cur.fetchall()]
        finally:
            con.close()

    def preview_table(self, table_name: str, limit: int = 100) -> pl.DataFrame:
        safe_table = "".join(c for c in table_name if c.isalnum() or c == "_")
        con = sqlite3.connect(self.db_path)
        con.row_factory = sqlite3.Row
        try:
            cur = con.execute(f'SELECT * FROM "{safe_table}" LIMIT ?', (limit,))
            rows = [dict(r) for r in cur.fetchall()]
            return pl.DataFrame(rows) if rows else pl.DataFrame()
        finally:
            con.close()


class RestApiConnector(BaseDataConnector):
    def __init__(self, url: str, headers: Optional[Dict[str, str]] = None, data_path: Optional[str] = None):
        self.url = url
        self.headers = headers or {}
        self.data_path = data_path

    def test_connection(self) -> Dict[str, Any]:
        try:
            with httpx.Client(timeout=10.0) as client:
                r = client.get(self.url, headers=self.headers)
                return {"ok": r.status_code < 400, "engine": "rest_api", "status_code": r.status_code}
        except Exception as exc:
            return {"ok": False, "engine": "rest_api", "message": str(exc)}

    def list_tables(self) -> List[str]:
        return ["endpoint_data"]

    def preview_table(self, table_name: str = "endpoint_data", limit: int = 100) -> pl.DataFrame:
        with httpx.Client(timeout=15.0) as client:
            r = client.get(self.url, headers=self.headers)
            r.raise_for_status()
            payload = r.json()
            if self.data_path:
                for key in self.data_path.split("."):
                    if isinstance(payload, dict):
                        payload = payload.get(key, [])
            if isinstance(payload, dict):
                for v in payload.values():
                    if isinstance(v, list):
                        payload = v
                        break
                else:
                    payload = [payload]
            if isinstance(payload, list):
                return pl.DataFrame(payload[:limit])
            return pl.DataFrame()


def build_connector(connector_type: str, config: Dict[str, Any]) -> BaseDataConnector:
    ctype = connector_type.lower()
    if ctype == "sqlite":
        return SQLiteConnector(config["path"])
    elif ctype == "postgresql":
        url = config.get("url") or (
            f"postgresql+psycopg2://{config['user']}:{config['password']}@{config['host']}:{config.get('port', 5432)}/{config['database']}"
        )
        return SQLAlchemyConnector(url, "postgresql")
    elif ctype == "mysql":
        url = config.get("url") or (
            f"mysql+pymysql://{config['user']}:{config['password']}@{config['host']}:{config.get('port', 3306)}/{config['database']}"
        )
        return SQLAlchemyConnector(url, "mysql")
    elif ctype == "mssql":
        url = config.get("url") or (
            f"mssql+pyodbc://{config['user']}:{config['password']}@{config['host']}:{config.get('port', 1433)}/{config['database']}?driver=ODBC+Driver+17+for+SQL+Server"
        )
        return SQLAlchemyConnector(url, "mssql")
    elif ctype == "rest_api":
        return RestApiConnector(config["url"], config.get("headers"), config.get("data_path"))
    else:
        raise ValueError(f"Unsupported connector type: {connector_type}")

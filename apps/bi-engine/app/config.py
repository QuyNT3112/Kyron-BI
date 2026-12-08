from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    APP_NAME: str = "KYRON BI Engine"
    APP_VERSION: str = "2.0.0"
    INTERNAL_SERVICE_TOKEN: str = "kyron_internal_token_change_in_production"

    DATA_DIR: Path = Path("./data")
    MAX_UPLOAD_SIZE_MB: int = 200
    QUERY_TIMEOUT_SECONDS: int = 30
    QUERY_MAX_ROWS: int = 50000

    DATABASE_URL: str = "postgresql://kyron:kyron_dev_password_change_me@localhost:5432/kyron_bi"
    REDIS_URL: str = "redis://localhost:6379/0"
    REDIS_ENABLED: bool = False
    QUERY_CACHE_TTL_SECONDS: int = 300

    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "llama3.1:8b"
    OLLAMA_TIMEOUT_SECONDS: int = 45

    @property
    def uploads_dir(self) -> Path:
        p = self.DATA_DIR / "uploads"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def duckdb_dir(self) -> Path:
        p = self.DATA_DIR / "duckdb"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def datasets_dir(self) -> Path:
        p = self.DATA_DIR / "datasets"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def jobs_dir(self) -> Path:
        p = self.DATA_DIR / "jobs"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def exports_dir(self) -> Path:
        p = self.DATA_DIR / "exports"
        p.mkdir(parents=True, exist_ok=True)
        return p


settings = Settings()

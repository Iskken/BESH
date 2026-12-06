import os
from pathlib import Path

_loaded = False

def load_env() -> None:
    global _loaded
    if _loaded:
        return
    _loaded = True

    env_paths = [
        Path("price-tracker/.env"),
        Path(".env"),
        Path("../apps/web/.env.local"),
        Path("../../apps/web/.env.local"),
    ]
    for p in env_paths:
        if p.exists() and p.is_file():
            try:
                for line in p.read_text(encoding="utf-8", errors="ignore").splitlines():
                    stripped = line.strip()
                    if not stripped or stripped.startswith("#"):
                        continue
                    # Strip inline comment if unquoted or simplistic
                    # Let's handle KEY=VALUE # comment properly
                    if "=" not in stripped:
                        continue
                    key_part, val_part = stripped.split("=", 1)
                    key = key_part.strip()
                    val = val_part.strip()

                    # Handle inline comments like VAL # comment
                    # if val is quoted, comment inside quotes isn't a comment, but simple split by # outside quotes works
                    if "#" in val and not (val.startswith('"') and val.endswith('"')) and not (val.startswith("'") and val.endswith("'")):
                        # check if quote is unclosed or if # is outside
                        # simplified: split by # if not fully quoted
                        val = val.split("#", 1)[0].strip()

                    # Strip surrounding quotes
                    if (val.startswith('"') and val.endswith('"')) or (val.startswith("'") and val.endswith("'")):
                        val = val[1:-1]

                    if key and (not os.environ.get(key) or os.environ.get(key) == ""):
                        os.environ[key] = val
            except Exception:
                pass

def get_setting(name: str, default: str | None = None) -> str | None:
    load_env()
    val = os.environ.get(name)
    if val is None or val == "":
        return default
    return val

"""Resolve only the two directories needed by standalone supervision commands."""
import json
import subprocess
from pathlib import Path


def storage_paths():
    root = Path(__file__).resolve().parents[2]
    source = (
        "import {config} from './packages/backend/src/config.ts';"
        "console.log(JSON.stringify([config.analyticsRoot, config.supervisionRoot]))"
    )
    data = subprocess.check_output(
        ["node", "--env-file-if-exists=.env", "--input-type=module", "-e", source],
        cwd=root, encoding="utf-8",
    )
    analytics, supervision = json.loads(data)
    return Path(analytics) / "db", Path(supervision)

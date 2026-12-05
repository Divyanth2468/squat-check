"""Creates (if needed) and updates the Hugging Face Space from the working tree, using the Hub API.

Usage: .venv/bin/python scripts/deploy_hf.py <user>/<space> [--secret GEMINI_API_KEY=...]
Needs `hf auth login` with a write token. The Space README (front-matter) comes from
deploy/README.hf.md; ignored local folders (.venv, data, models, samples, node_modules) are not uploaded.
"""

from __future__ import annotations

import argparse
import shutil
import tempfile
from pathlib import Path

from huggingface_hub import HfApi

ROOT = Path(__file__).resolve().parent.parent
IGNORE = shutil.ignore_patterns(
    ".git", ".venv", "data", "models", "samples", "node_modules", ".env", "__pycache__", ".hf-deploy",
    "BUILD_STORY.md", ".DS_Store", ".oxlintrc.json",
)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("space", help="<user>/<space>")
    parser.add_argument("--secret", action="append", default=[], help="KEY=VALUE secret to set on the Space")
    args = parser.parse_args()

    api = HfApi()
    api.create_repo(args.space, repo_type="space", space_sdk="docker", exist_ok=True, private=False)
    for pair in args.secret:
        key, _, value = pair.partition("=")
        api.add_space_secret(args.space, key, value)
        print(f"secret {key} set")

    with tempfile.TemporaryDirectory() as tmp:
        staging = Path(tmp) / "space"
        shutil.copytree(ROOT, staging, ignore=IGNORE)
        shutil.copy(ROOT / "deploy" / "README.hf.md", staging / "README.md")
        (staging / "models").mkdir()  # the Dockerfile downloads the model at build time
        info = api.upload_folder(
            folder_path=str(staging), repo_id=args.space, repo_type="space",
            commit_message="Deploy from local working tree", delete_patterns=["*"],
        )
    print("uploaded:", info)
    print(f"https://huggingface.co/spaces/{args.space}")


if __name__ == "__main__":
    main()

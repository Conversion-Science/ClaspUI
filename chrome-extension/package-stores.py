"""Create unsigned Chrome and Firefox packages and Mozilla's source archive."""

import argparse
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "LATEST_claspUI-extension"
FIREFOX_ID = "claspui@conversion-science"

FILES = (
    "background-entry.mjs", "background.js", "status-ui.js", "ui-kit.js", "ui-kit.css", "extension-ui.js", "theme.css", "page.css", "github-app-config.js", "github-device.js", "content.css", "content.js", "privacy.html", "setup.html", "setup.js",
    "mapper-sources.js", "mapper-content.js", "mapper-viewer.js", "mapper.css", "mapper.html",
    "mapper-analysis.mjs", "mapper-worker.mjs", "mapper-ui.js", "mapper-ui.css",
    "mapper-ai.js", "mapper-ai-ui.js", "mapper-ai-vault.js", "mapper-ai.css",
    "mapper-export.js", "mapper-export-ui.js",
    "icons/icon16.png", "icons/icon48.png", "icons/icon128.png",
    "icons/logo-black.svg", "icons/logo-white.svg", "fonts/plus-jakarta-sans.woff2", "fonts/LICENSE",
    "lib/prettier/LICENSE", "lib/prettier/standalone.js",
    "lib/prettier/parser-babel.js", "lib/prettier/parser-html.js",
    "lib/prettier/plugins/estree.js", "lib/prettier/plugins/postcss.js",
)


def write_zip(destination, files):
    with ZipFile(destination, "w", compression=ZIP_DEFLATED) as archive:
        for name, data in sorted(files.items()):
            archive.writestr(ZipInfo(name, (1980, 1, 1, 0, 0, 0)), data, compress_type=ZIP_DEFLATED)


def manifest_bytes(manifest):
    return (json.dumps(manifest, indent=2) + "\n").encode()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "dist")
    parser.add_argument("--github-client-id", default="", help="Public GitHub App Client ID with Device Flow enabled")
    parser.add_argument("--github-app-slug", default="", help="GitHub App slug for the repository installation link")
    args = parser.parse_args()
    if bool(args.github_client_id) != bool(args.github_app_slug):
        parser.error("Supply both GitHub App options together.")
    if args.github_client_id and (not re.fullmatch(r"[A-Za-z0-9._-]{8,128}", args.github_client_id) or
                                  not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,98}", args.github_app_slug)):
        parser.error("Invalid GitHub App public Client ID or slug.")
    args.output.mkdir(parents=True, exist_ok=True)

    source_manifest = json.loads((SOURCE / "manifest.json").read_text(encoding="utf-8"))
    vendor = tuple(file.relative_to(SOURCE).as_posix() for file in sorted((SOURCE / "mapper-vendor").iterdir()) if file.is_file())
    files = {name: (SOURCE / name).read_bytes() for name in (*FILES, *vendor)}
    if args.github_client_id:
        app = {"clientId": args.github_client_id, "appSlug": args.github_app_slug}
        files["github-app-config.js"] = ("globalThis.claspGithubApp = Object.freeze(" + json.dumps(app) + ");\n").encode()
    version = source_manifest["version"]
    chrome = {key: value for key, value in source_manifest.items() if key != "key"}
    firefox = {key: value for key, value in chrome.items() if key not in {"oauth2", "minimum_chrome_version"}}
    firefox["background"] = {"scripts": ["mapper-sources.js", "mapper-ai.js", "mapper-ai-vault.js", "github-app-config.js", "github-device.js", "background.js"]}
    firefox["browser_specific_settings"] = {
        "gecko": {
            "id": FIREFOX_ID,
            "strict_min_version": "140.0",
            "data_collection_permissions": {
                "required": ["authenticationInfo", "personallyIdentifyingInfo", "websiteContent"]
            }
        },
        "gecko_android": {"strict_min_version": "142.0"}
    }

    prefix = "claspui-" + version
    write_zip(args.output / (prefix + "-chromium-test.zip"), {**files, "manifest.json": manifest_bytes(source_manifest)})
    write_zip(args.output / (prefix + "-chrome.zip"), {**files, "manifest.json": manifest_bytes(chrome)})
    write_zip(args.output / (prefix + "-firefox.zip"), {**files, "manifest.json": manifest_bytes(firefox)})
    source = {"LATEST_claspUI-extension/" + name: data for name, data in files.items()}
    source["LATEST_claspUI-extension/manifest.json"] = manifest_bytes(source_manifest)
    source["package-stores.py"] = Path(__file__).read_bytes()
    source["BUILD.md"] = (
        "# ClaspUI Firefox build\n\n"
        "Run with Python 3.9+ from the source archive root:\n\n"
        "    python package-stores.py\n\n"
        "Upload the Firefox ZIP from dist/. The application JavaScript is plain source. "
        "The packaged Prettier files are unmodified browser distributions from the official "
        "prettier@3.10.1 npm package. parser-babel.js and parser-html.js correspond to "
        "plugins/babel.js and plugins/html.js. See lib/prettier/LICENSE.\n\n"
        "The offline mapper bundles web-tree-sitter@0.25.10 and selected grammar binaries "
        "from tree-sitter-wasm@2.0.5. Only the grammar compression and runtime file extension "
        "differ from the npm artifacts. See mapper-vendor/LICENSE-runtime.txt and "
        "mapper-vendor/LICENSE-grammars.txt.\n\n"
        "Local exports bundle the jsPDF 4.2.1 and fflate 0.8.4 browser distributions. "
        "See mapper-vendor/LICENSE-jspdf.txt and mapper-vendor/LICENSE-fflate.txt. "
        "The font is Plus Jakarta Sans from @fontsource-variable/plus-jakarta-sans@5.3.1. See fonts/LICENSE.\n"
    ).encode()
    write_zip(args.output / (prefix + "-firefox-source.zip"), source)
    print(args.output.resolve())


if __name__ == "__main__":
    main()

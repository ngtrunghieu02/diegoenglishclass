from pathlib import Path
import json

root = Path(__file__).resolve().parent.parent
dist = root / "dist"
(dist / "server").mkdir(parents=True, exist_ok=True)
(dist / ".openai").mkdir(exist_ok=True)
(dist / ".openai" / "hosting.json").write_text((root / ".openai" / "hosting.json").read_text())
page = (root / "worker" / "page.html").read_text()
(dist / "server" / "index.js").write_text(
    "const PAGE = " + json.dumps(page, ensure_ascii=False) + ";\n" + (root / "worker" / "index.js").read_text()
)
if (dist / "index.html").exists():
    (dist / "index.html").unlink()

"""Dev helper: boot a local SVM + the copilot server, run the demo commands, capture screenshots.

Not part of the product. Produces docs/screenshots/*.png used by the README and
the submission.
"""

import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "screenshots"
PORT = int(os.environ.get("SHOT_PORT", "8791"))
DATA = ROOT / "state-shot"
SURFPOOL = ROOT / "tools" / "surfpool" / "surfpool"


def wait_url(url, timeout=40):
    start = time.time()
    while time.time() - start < timeout:
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status == 200:
                    return True
        except Exception:
            time.sleep(0.5)
    return False


def rpc_up():
    try:
        req = urllib.request.Request(
            "http://127.0.0.1:8899",
            data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": "getHealth"}).encode(),
            headers={"content-type": "application/json"},
        )
        with urllib.request.urlopen(req, timeout=2) as r:
            return r.status == 200
    except Exception:
        return False


def post_command(text):
    req = urllib.request.Request(
        f"http://127.0.0.1:{PORT}/api/command",
        data=json.dumps({"text": text}).encode(),
        headers={"content-type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.loads(r.read().decode())


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ)
    env["PATH"] = f"{ROOT}/.tools/node/bin:" + env.get("PATH", "")
    env["PORT"] = str(PORT)
    env["DATA_DIR"] = str(DATA)
    env["SOLANA_RPC_URL"] = "http://127.0.0.1:8899"
    env["CLUSTER"] = "local"
    env["DEMO_MODE"] = os.environ.get("DEMO_MODE", "1")

    surf = None
    if not rpc_up():
        surf = subprocess.Popen(
            [str(SURFPOOL), "start", "--no-tui", "--offline", "--port", "8899"],
            stdout=open(ROOT / "state-shot-surfpool.log", "wb"),
            stderr=subprocess.STDOUT,
        )
    if not wait_url(f"http://127.0.0.1:8899"):
        pass  # rpc_up only speaks JSON-RPC; fall through and let the server decide

    server = subprocess.Popen(
        ["node", str(ROOT / "dist/src/server.js")],
        cwd=str(ROOT),
        env=env,
        stdout=open(ROOT / "state-shot-server.log", "wb"),
        stderr=subprocess.STDOUT,
    )
    try:
        if not wait_url(f"http://127.0.0.1:{PORT}/api/health"):
            print("server did not come up")
            print((ROOT / "state-shot-server.log").read_text()[-3000:])
            return 1
        commands = sys.argv[1:] or [
            "deposit 2500 USDC",
            "long SOL 5 SOL at 3x, stop at 68",
            "long SOL 1 SOL at 3x, stop at 90",
            "show status",
        ]
        for c in commands:
            res = post_command(c)
            t = res["turn"]
            print(f"> {c}\n  verdict={t['decision']['verdict']} :: {t['decision']['explanation'][:150]}")
        from playwright.sync_api import sync_playwright

        with sync_playwright() as p:
            browser = p.chromium.launch(args=["--no-sandbox"])
            page = browser.new_page(viewport={"width": 1440, "height": 1040}, device_scale_factor=2)
            page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
            page.wait_for_timeout(3000)
            page.screenshot(path=str(OUT / "dashboard.png"), full_page=True)
            print("saved", OUT / "dashboard.png")
            browser.close()

        if os.environ.get("SHOT_SHOCK", "1") == "1":
            req = urllib.request.Request(
                f"http://127.0.0.1:{PORT}/api/demo/shock",
                data=json.dumps({"pct": -0.08}).encode(),
                headers={"content-type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=40) as r:
                shock = json.loads(r.read().decode())
            print("shock:", round(shock["shock"] * 100, 2), "events:", shock["events"])
        time.sleep(1.5)

        from playwright.sync_api import sync_playwright

        with sync_playwright() as p:
            browser = p.chromium.launch(args=["--no-sandbox"])
            page = browser.new_page(viewport={"width": 1440, "height": 1040}, device_scale_factor=2)
            page.goto(f"http://127.0.0.1:{PORT}/", wait_until="networkidle")
            page.wait_for_timeout(2500)
            try:
                page.click("#verify-btn")
                page.wait_for_timeout(2500)
            except Exception as exc:
                print("verify click skipped:", exc)
            page.screenshot(path=str(OUT / "dashboard-stop.png"), full_page=True)
            page.set_viewport_size({"width": 430, "height": 900})
            page.wait_for_timeout(1200)
            page.screenshot(path=str(OUT / "dashboard-mobile.png"), full_page=False)
            print("saved", OUT / "dashboard-stop.png", "and dashboard-mobile.png")
            browser.close()
        return 0
    finally:
        server.terminate()
        try:
            server.wait(timeout=10)
        except Exception:
            server.kill()
        if surf:
            surf.terminate()
            try:
                surf.wait(timeout=10)
            except Exception:
                surf.kill()


if __name__ == "__main__":
    raise SystemExit(main())

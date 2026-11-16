# ==== Resume Shortlister: one-click setup (GPU model + login + Cloudflare link). About 5-8 minutes. ====
# Generated into the notebook by colab/build_notebook.py. Uses MODEL, LOGIN_USER, LOGIN_PASSWORD,
# CONTEXT_LENGTH and PARALLEL from the settings cell and APP_BUNDLE from the app-code cell.
import base64, io, os, re, secrets, shutil, subprocess, sys, tarfile, time, urllib.request
from pathlib import Path

APP = Path("/content/Resume_Analyzer")
LOGS = Path("/content/logs")
LOGS.mkdir(exist_ok=True)


def step(msg):
    print(f"\n>> {msg}", flush=True)


def sh(cmd, **kw):
    return subprocess.run(cmd, shell=True, check=True, **kw)


def wait_http(url, seconds, auth=None):
    req = urllib.request.Request(url)
    if auth:
        req.add_header("Authorization", "Basic " + base64.b64encode(auth.encode()).decode())
    for _ in range(seconds):
        try:
            with urllib.request.urlopen(req, timeout=5):
                return True
        except Exception:
            time.sleep(1)
    return False


step("Checking for a GPU")
gpu = subprocess.run("nvidia-smi --query-gpu=name,memory.total --format=csv,noheader", shell=True, capture_output=True, text=True)
if gpu.returncode != 0:
    raise SystemExit("No GPU. In the menu choose Runtime > Change runtime type > T4 GPU, then Runtime > Run all again.")
print("GPU:", gpu.stdout.strip())

step("Unpacking the app")
if APP.exists():
    shutil.rmtree(APP)
APP.mkdir(parents=True)
with tarfile.open(fileobj=io.BytesIO(base64.b64decode(APP_BUNDLE)), mode="r:xz") as tar:
    try:
        tar.extractall(APP, filter="data")
    except TypeError:  # Python without tarfile filters
        tar.extractall(APP)

step("Installing Python packages")
sh(f"{sys.executable} -m pip install -q -r {APP}/Backend/requirements.txt", stdout=subprocess.DEVNULL)

step("Installing the AI model server (Ollama)")
if not shutil.which("ollama"):
    sh("(which zstd && which lspci) > /dev/null 2>&1 || (apt-get -qq update && apt-get -qq install -y zstd pciutils lshw) > /dev/null 2>&1")
    sh("curl -fsSL https://ollama.com/install.sh | sh > /content/logs/ollama-install.log 2>&1")
# stop anything left from an earlier Run all
subprocess.run("pkill -f 'ollama serve'; pkill -f 'uvicorn app.main'; pkill -f cloudflared", shell=True)
time.sleep(2)
ollama_env = {
    **os.environ,
    "OLLAMA_HOST": "127.0.0.1:11434",
    # without this Ollama's small default context silently cuts long CVs off
    "OLLAMA_CONTEXT_LENGTH": str(CONTEXT_LENGTH),
    "OLLAMA_NUM_PARALLEL": str(PARALLEL),
    "OLLAMA_FLASH_ATTENTION": "1",
    "OLLAMA_KV_CACHE_TYPE": "q8_0",
    "OLLAMA_KEEP_ALIVE": "-1",
}
subprocess.Popen(["ollama", "serve"], env=ollama_env, stdout=open(LOGS / "ollama.log", "w"), stderr=subprocess.STDOUT)
if not wait_http("http://127.0.0.1:11434/api/version", 60):
    raise SystemExit("Ollama did not start. See /content/logs/ollama.log")

step(f"Downloading {MODEL} (first time only, a few minutes)")
pull = subprocess.run(["ollama", "pull", MODEL], env=ollama_env, capture_output=True, text=True)
if pull.returncode != 0:
    raise SystemExit(f"Could not download {MODEL}:\n{pull.stderr[-2000:]}")
print("Downloaded", MODEL)

step("Loading the model onto the GPU")
sh(f"ollama run {MODEL} 'Reply with OK' > /dev/null", env=ollama_env)
ps = subprocess.run("ollama ps", shell=True, capture_output=True, text=True, env=ollama_env).stdout
print(ps)
if "100% GPU" not in ps:
    print("WARNING: the model is not fully on the GPU, so it will be slow. Check Runtime > Change runtime type > T4 GPU, "
          "or set MODEL = \"qwen2.5:7b\" in the settings cell.")

step("Configuring login and settings")
password = LOGIN_PASSWORD or secrets.token_urlsafe(9)
(APP / "Backend" / ".env").write_text(f"""LLM_PROVIDERS=LLM
LLM_LABEL={MODEL} (Colab GPU)
LLM_BASE_URL=http://127.0.0.1:11434/v1
LLM_API_KEY=
LLM_MODEL={MODEL}
LLM_REASONING_EFFORT=
LLM_JSON_MODE=true
LLM_CONCURRENCY={PARALLEL}
LLM_TIMEOUT=900
LLM_CONTEXT_LENGTH={CONTEXT_LENGTH}
MAX_RESUMES=20
HTPASSWD_FILE=.htpasswd
LOG_DIR=/content/logs/app
""")
(APP / "Backend" / ".htpasswd").unlink(missing_ok=True)
sh(f"cd {APP}/Backend && {sys.executable} make_htpasswd.py {LOGIN_USER}",
   env={**os.environ, "HTPASSWD_PASSWORD": password}, stdout=subprocess.DEVNULL)

step("Starting the app")
# --no-proxy-headers: the app itself reads CF-Connecting-IP (set by Cloudflare) for the login rate limit
subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8400", "--no-proxy-headers"],
                 cwd=APP / "Backend", stdout=open(LOGS / "app.log", "w"), stderr=subprocess.STDOUT)
if not wait_http("http://127.0.0.1:8400/api/health", 60, auth=f"{LOGIN_USER}:{password}"):
    raise SystemExit("The app did not start. See /content/logs/app.log")

step("Opening a Cloudflare link")
if not Path("/content/cloudflared").exists():
    urllib.request.urlretrieve("https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64",
                               "/content/cloudflared")
    os.chmod("/content/cloudflared", 0o755)
log = LOGS / "cloudflared.log"
subprocess.Popen(["/content/cloudflared", "tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:8400"],
                 stdout=open(log, "w"), stderr=subprocess.STDOUT)
url = None
for _ in range(60):
    m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", log.read_text())
    if m:
        url = m.group(0)
        break
    time.sleep(1)
if not url:
    raise SystemExit("No Cloudflare link. See /content/logs/cloudflared.log")
if not wait_http(url + "/api/health", 60, auth=f"{LOGIN_USER}:{password}"):
    print("The link is not answering yet; give it a minute before opening it.")

print("\n" + "=" * 60)
print(f"  READY  Open: {url}")
print(f"  Username: {LOGIN_USER}")
print(f"  Password: {password}")
print("=" * 60)
print("Keep this tab open. The link stops working when this Colab session ends.")
print("Logs: /content/logs (app.log, ollama.log, cloudflared.log)")

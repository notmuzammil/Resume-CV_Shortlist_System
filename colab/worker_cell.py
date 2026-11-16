# ==== Model worker: Ollama on the Colab GPU + a public Cloudflare link. Stop this cell to stop the worker. ====
# The model is cached on your Google Drive (DRIVE_DIR), so it downloads only once.
import os, re, shutil, subprocess, time, urllib.request
from google.colab import drive

drive.mount("/content/drive")
CACHE = f"{DRIVE_DIR}/ollama_models"   # on Drive: survives between sessions
LOCAL = "/content/ollama_models"       # on the Colab disk: fast to load
os.makedirs(CACHE, exist_ok=True)
os.makedirs("/content/logs", exist_ok=True)

if subprocess.run("nvidia-smi", shell=True, capture_output=True).returncode != 0:
    raise SystemExit("No GPU: Runtime > Change runtime type > T4 GPU, then run again.")

print(">> Installing Ollama")
if not shutil.which("ollama"):
    subprocess.run("which zstd >/dev/null || (apt-get -qq update && apt-get -qq install -y zstd) >/dev/null; "
                   "curl -fsSL https://ollama.com/install.sh | sh > /content/logs/ollama-install.log 2>&1",
                   shell=True, check=True)

print(">> Copying the cached model from Drive")
shutil.copytree(CACHE, LOCAL, dirs_exist_ok=True)

print(">> Starting Ollama")
subprocess.run("pkill -f 'ollama serve'; pkill -f cloudflared", shell=True)
env = {**os.environ, "OLLAMA_HOST": "127.0.0.1:11434", "OLLAMA_MODELS": LOCAL, "OLLAMA_KEEP_ALIVE": "-1",
       "OLLAMA_CONTEXT_LENGTH": str(CONTEXT_LENGTH), "OLLAMA_NUM_PARALLEL": str(PARALLEL),
       "OLLAMA_FLASH_ATTENTION": "1", "OLLAMA_KV_CACHE_TYPE": "q8_0"}
subprocess.Popen(["ollama", "serve"], env=env, stdout=open("/content/logs/ollama.log", "w"), stderr=subprocess.STDOUT)
time.sleep(5)

if MODEL not in subprocess.run(["ollama", "list"], env=env, capture_output=True, text=True).stdout:
    print(f">> Downloading {MODEL} (first time only) and saving it to Drive")
    subprocess.run(["ollama", "pull", MODEL], env=env, check=True, stdout=subprocess.DEVNULL)
    shutil.copytree(LOCAL, CACHE, dirs_exist_ok=True)

print(">> Loading the model onto the GPU")
subprocess.run(["ollama", "run", MODEL, "Reply with OK"], env=env, check=True, capture_output=True)
print(subprocess.run(["ollama", "ps"], env=env, capture_output=True, text=True).stdout)

print(">> Opening the Cloudflare link")
CLOUDFLARED = f"{DRIVE_DIR}/cloudflared"
if not os.path.exists(CLOUDFLARED):
    urllib.request.urlretrieve("https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64", CLOUDFLARED)
shutil.copy(CLOUDFLARED, "/content/cloudflared")
os.chmod("/content/cloudflared", 0o755)
# Ollama only answers requests addressed to localhost, so the tunnel rewrites the Host header
subprocess.Popen(["/content/cloudflared", "tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:11434",
                  "--http-host-header", "localhost:11434"],
                 stdout=open("/content/logs/cloudflared.log", "w"), stderr=subprocess.STDOUT)
url = None
for _ in range(60):
    m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", open("/content/logs/cloudflared.log").read())
    if m:
        url = m.group(0)
        break
    time.sleep(1)
if not url:
    raise SystemExit("No Cloudflare link: see /content/logs/cloudflared.log")

print("\n" + "=" * 64)
print("  WORKER READY. Put these lines in Backend/.env and restart the app:")
print("    OLLAMA_TARGET=colab")
print(f"    OLLAMA_COLAB_URL={url}")
print(f"  Model: {MODEL}")
print("=" * 64)
print("Keep this tab open. Stop this cell (or close the session) to stop the worker.\n")

while True:
    alive = subprocess.run(["pgrep", "-f", "ollama serve"], capture_output=True).returncode == 0
    print(time.strftime("%H:%M"), "worker running" if alive else "OLLAMA STOPPED: run this cell again", url, flush=True)
    time.sleep(600)

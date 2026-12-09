# Running on the GPU server ("Local CUDA")

For the Ubuntu 22.04 server with an NVIDIA RTX 4000 Ada (20 GB), 8 CPUs and 32 GB RAM. The app and the model both
run on the server, so Colab and the Cloudflare link are not needed. The model setup is the same as the Colab
notebook (`qwen2.5:14b`, 16k context, 2 CVs at a time, flash attention, q8_0 cache), and it uses **at most 70% of
the GPU memory** (about 14 GB of 20 GB).

## 1. Ollama with the tuned settings

```bash
nvidia-smi                                    # the GPU must be listed; if not, install the NVIDIA driver first
curl -fsSL https://ollama.com/install.sh | sh # installs Ollama as a systemd service
sudo mkdir -p /etc/systemd/system/ollama.service.d
sudo cp server/ollama-override.conf /etc/systemd/system/ollama.service.d/override.conf
sudo systemctl daemon-reload && sudo systemctl restart ollama
ollama pull qwen2.5:14b                       # ~9 GB, once
ollama run qwen2.5:14b "Reply with OK"        # loads it onto the GPU
ollama ps                                     # must say 100% GPU and CONTEXT 16384
nvidia-smi                                    # about 13-14 GB used of 20 GB
```

If `ollama ps` shows a CPU/GPU split (e.g. `10%/90% CPU/GPU`), Ollama estimated more than the 70% limit and moved
part of the model to the CPU, which is much slower. Then set `OLLAMA_NUM_PARALLEL=1` in the override and
`OLLAMA_LOCAL_CONCURRENCY=1` in `Backend/.env` (about 11.7 GB, 58%), and restart both.

## 2. The app

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r Backend/requirements.txt
(cd Frontend && npm ci && npm run build)
(cd Backend && python make_htpasswd.py admin) # the login; asks for a password
```

Create `Backend/.env` from `Backend/.env.example`, with these values for the server:

```
LLM_PROVIDERS=OLLAMA
LLM_DEFAULT_PROVIDER=ollama
LLM_DEFAULT_MODEL=qwen2.5:14b
OLLAMA_TARGET=local
OLLAMA_LOCAL_HOST=http://127.0.0.1:11434
OLLAMA_LOCAL_CONCURRENCY=2
OLLAMA_LOCAL_TIMEOUT=300
OLLAMA_CONTEXT_LENGTH=16384
OLLAMA_JSON_MODE=true
OLLAMA_REASONING_EFFORT=none
HTPASSWD_FILE=.htpasswd
```

`OLLAMA_LOCAL_CONCURRENCY` must equal `OLLAMA_NUM_PARALLEL` in the override: more would only queue inside Ollama
(and use up the timeout), fewer leaves a GPU slot idle.

Start it with pm2 from the activated venv, so pm2 finds the venv's `uvicorn`:

```bash
source .venv/bin/activate && pm2 start ecosystem.config.js && pm2 save
```

The app listens on port 8400 over plain HTTP: put nginx or Caddy with HTTPS in front of it before giving the
address to anyone.

## 3. Check it

- In the app, the AI method menu shows **Ollama (local CUDA)** with `qwen2.5:14b`, selected.
- While a shortlist runs, `nvidia-smi` stays at about 13-14 GB (70% or less) and `ollama ps` still says 100% GPU.
- `Backend/logs` shows one `answered in ...s` line per CV, and no "cut off" warning.

## Tuning notes

GPU memory for `qwen2.5:14b`: ~9 GB weights, ~1.7 GB per CV slot (16k context, q8_0 cache), ~1 GB working memory.

| CVs at a time | GPU memory | Of 20 GB |
|---|---|---|
| 1 | ~11.7 GB | 58% |
| **2 (used)** | **~13.4 GB** | **67%** |
| 3 | ~15.1 GB | 75%, over the limit |
| 4 | ~16.8 GB | 84%, over the limit |

- The 70% limit is enforced by `OLLAMA_GPU_OVERHEAD` (6 GiB kept free): Ollama never plans past it.
- It limits GPU **memory**. How busy the GPU's cores are (`GPU-Util` in `nvidia-smi`) is not capped: it runs at
  full speed while CVs are screened and drops to 0% when idle.
- The 16k context is kept on purpose: a smaller one would fit more CVs at a time but can silently cut off long CVs.
- Scores match Colab's closely (same model, settings, seed), but a different GPU can move a score by a point or two.

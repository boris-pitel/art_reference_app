#!/usr/bin/env bash
set -euo pipefail
trial_dir=/workspace/frame-search-ai-trial
mkdir -p "$trial_dir"
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader
if ! command -v ollama >/dev/null; then
  curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \
    https://ollama.com/install.sh --output "$trial_dir/install-ollama.sh"
  sha256sum "$trial_dir/install-ollama.sh" > "$trial_dir/installer.sha256"
  bash "$trial_dir/install-ollama.sh" > "$trial_dir/install.log" 2>&1
fi
export OLLAMA_HOST=127.0.0.1:11434
export OLLAMA_MODELS="$trial_dir/models"
export OLLAMA_NO_CLOUD=1
export OLLAMA_CONTEXT_LENGTH=8192
export OLLAMA_NUM_PARALLEL=1
if ! curl --fail --silent "$OLLAMA_HOST/api/version" >/dev/null; then
  nohup ollama serve > "$trial_dir/ollama.log" 2>&1 < /dev/null &
  echo $! > "$trial_dir/ollama.pid"
fi
for attempt in $(seq 1 30); do
  if curl --fail --silent "$OLLAMA_HOST/api/version" > "$trial_dir/version.json"; then break; fi
  sleep 1
done
curl --fail --silent "$OLLAMA_HOST/api/version"
ollama pull qwen3:14b > "$trial_dir/model-download.log" 2>&1
curl --fail --silent "$OLLAMA_HOST/api/tags" > "$trial_dir/models.json"
printf '\nModel download complete. Ollama listens only on loopback.\n'

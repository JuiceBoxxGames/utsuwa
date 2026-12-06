# OmniVoice Proxy

This directory contains the self-hosted OmniVoice example: an
[audio.cpp](https://github.com/0xshug0/audio.cpp) backend (`OmniVoice` GGUF) plus
a small FastAPI facade that keeps the OpenAI-compatible surface the Utsuwa
OmniVoice client expects. Both processes run in one container.

For installation instructions, connection details, and troubleshooting, see the
[OmniVoice setup guide](../../src/content/docs/guides/omnivoice.md).

## Files

- `omnivoice-proxy.py` — FastAPI facade for `/v1/audio/speech`, `/v1/models`, `/v1/voices`, and `/health`; forwards synthesis to audio.cpp.
- `start.sh` — starts the backend, waits for its health endpoint, then the facade; exits if either process dies.
- `server.json` / `server.cpu.json` — audio.cpp backend configuration for CUDA and CPU.
- `Dockerfile` — single image built on top of the audio.cpp image (CUDA by default, `full-cpu` for CPU).
- `docker-compose.yaml` — GPU setup.
- `docker-compose.cpu.yaml` — CPU-only variant.
- `requirements.txt` — Python dependencies for running the facade outside Docker.
- `test-omnivoice.py` — integration test that checks the endpoints and synthesises a short clip.
- `test_mapping.py` — unit tests for the request mapping and profile keys (no network, no model).

## Model and voices

The GGUF model and the voices are not part of the image. The compose files mount:

- `./models` → `/models` (read-only), expected layout
  `models/OmniVoice-GGUF/omnivoice-q8_0.gguf`
- `./voices` → `/data/voices` (cloned voices as `.wav` + `.txt`, plus generated
  preset profiles under `profiles/`)

Keep the `voices` directory out of version control. It contains personal voice
material.

## Running outside Docker

Start an audio.cpp server on `127.0.0.1:11441`, then:

```bash
pip install -r tools/omnivoice/requirements.txt
python tools/omnivoice/omnivoice-proxy.py --backend http://127.0.0.1:11441
```

Run the unit tests with:

```bash
python3 -m unittest discover -s tools/omnivoice -p 'test_*.py'
```

The route tests use FastAPI's test client and need no backend or model.

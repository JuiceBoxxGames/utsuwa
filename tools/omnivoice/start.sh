#!/usr/bin/env bash
# Start the audio.cpp backend and the Utsuwa-compatible proxy in one container.
# If either process dies, both are stopped so the container restart policy can
# bring the pair back.
set -euo pipefail

cd /app

backend_config="${AUDIOCPP_CONFIG:-/app/server.json}"
backend_url="${OMNIVOICE_BACKEND:-http://127.0.0.1:11441}"
proxy_port="${OMNIVOICE_PORT:-8881}"

/app/entrypoint.sh server --config "$backend_config" &
backend_pid=$!

ready=0
for _ in $(seq 1 180); do
	if curl -fsS "${backend_url}/health" >/dev/null 2>&1; then
		ready=1
		break
	fi
	if ! kill -0 "$backend_pid" 2>/dev/null; then
		echo "audio.cpp backend exited during startup" >&2
		wait "$backend_pid" || true
		exit 1
	fi
	sleep 2
done

if [ "$ready" -ne 1 ]; then
	echo "audio.cpp backend did not become healthy in time" >&2
	kill -TERM "$backend_pid" 2>/dev/null || true
	wait "$backend_pid" || true
	exit 1
fi

python3 /app/omnivoice-proxy.py \
	--host 0.0.0.0 \
	--port "$proxy_port" \
	--backend "$backend_url" \
	--voices-dir "${OMNIVOICE_VOICES_DIR:-/data/voices}" &
proxy_pid=$!

stop_both() {
	kill -TERM "$proxy_pid" "$backend_pid" 2>/dev/null || true
	# Give both processes a short grace period, then force them down so the
	# container exits and the restart policy can act.
	for _ in $(seq 1 10); do
		if ! kill -0 "$proxy_pid" 2>/dev/null && ! kill -0 "$backend_pid" 2>/dev/null; then
			break
		fi
		sleep 1
	done
	kill -KILL "$proxy_pid" "$backend_pid" 2>/dev/null || true
}
trap stop_both TERM INT

# Wait for the first process to exit, then stop the sibling.
status=0
wait -n "$backend_pid" "$proxy_pid" || status=$?
stop_both
wait || true
exit "$status"

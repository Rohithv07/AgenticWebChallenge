#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PIDS=()

cleanup() {
  echo ""
  echo "Stopping local ScholarCommons origins..."
  for pid in "${PIDS[@]:-}"; do
    kill "$pid" 2>/dev/null || true
  done
}
trap cleanup EXIT INT TERM

serve_cors() {
  local dir="$1"
  local port="$2"
  node -e '
    const http = require("http");
    const fs = require("fs");
    const path = require("path");
    const root = process.argv[1];
    const port = Number(process.argv[2]);
    const types = {
      ".html": "text/html; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".json": "application/json; charset=utf-8"
    };
    http.createServer((req, res) => {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
      const reqPath = (req.url || "/").split("?")[0];
      const rel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
      const filePath = path.resolve(root, rel);
      if (!filePath.startsWith(path.resolve(root))) { res.writeHead(403); return res.end(); }
      fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); return res.end("Not found"); }
        res.writeHead(200, { "Content-Type": types[path.extname(filePath)] || "application/octet-stream" });
        res.end(data);
      });
    }).listen(port, "127.0.0.1");
  ' "$dir" "$port" &
  PIDS+=("$!")
}

serve_cors "$ROOT_DIR/sites/concierge" 8000
serve_cors "$ROOT_DIR/sites/peer-central" 8001
serve_cors "$ROOT_DIR/sites/peer-state" 8002
serve_cors "$ROOT_DIR/sites/peer-csr" 8003
serve_cors "$ROOT_DIR/sites/peer-hostile" 8004

echo "ScholarCommons Multi-Origin Dev Environment Running:"
echo "  Concierge (Caller): http://127.0.0.1:8000/"
echo "  Peer Central:       http://127.0.0.1:8001/"
echo "  Peer State:         http://127.0.0.1:8002/"
echo "  Peer CSR:           http://127.0.0.1:8003/"
echo "  Peer Hostile (QA):  http://127.0.0.1:8004/"
echo "Press Ctrl+C to stop."
wait

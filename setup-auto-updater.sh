#!/usr/bin/env bash
set -euo pipefail

EXT_DIR="$(cd "$(dirname "$0")" && pwd)"
UPDATER_DIR="$EXT_DIR/.updater"
mkdir -p "$UPDATER_DIR"

echo "========================================================"
echo " Muse AI Auto Allow - 1-Click Self-Updater Setup (Linux/macOS)"
echo "========================================================"
echo "Extension Folder: $EXT_DIR"

EXT_ID="$(python3 - <<PY
import json, os

target = os.path.realpath("$EXT_DIR")
candidates = [
    os.path.expanduser("~/.config/BraveSoftware/Brave-Browser/Default/Secure Preferences"),
    os.path.expanduser("~/.config/BraveSoftware/Brave-Browser/Default/Preferences"),
    os.path.expanduser("~/.config/google-chrome/Default/Secure Preferences"),
    os.path.expanduser("~/.config/google-chrome/Default/Preferences"),
    os.path.expanduser("~/.config/chromium/Default/Secure Preferences"),
    os.path.expanduser("~/.config/chromium/Default/Preferences"),
    os.path.expanduser("~/Library/Application Support/BraveSoftware/Brave-Browser/Default/Secure Preferences"),
    os.path.expanduser("~/Library/Application Support/BraveSoftware/Brave-Browser/Default/Preferences"),
]

for path in candidates:
    if not os.path.isfile(path):
        continue
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        settings = data.get("extensions", {}).get("settings", {})
        for ext_id, meta in settings.items():
            p = meta.get("path")
            if p and os.path.realpath(p) == target:
                print(ext_id)
                raise SystemExit(0)
    except SystemExit:
        raise
    except Exception:
        pass
PY
)"

if [ -z "$EXT_ID" ]; then
  echo "Could not auto-detect Extension ID."
  echo "Open the extension popup in Brave and click 'Copy Extension ID', then paste below:"
  read -r -p "Paste Extension ID: " EXT_ID
else
  echo "[OK] Auto-detected Extension ID: $EXT_ID"
fi

if [ -z "$EXT_ID" ]; then
  echo "[ERROR] Extension ID is required."
  exit 1
fi

cat > "$UPDATER_DIR/native-updater.py" <<'PY'
#!/usr/bin/env python3
import json
import os
import shutil
import struct
import sys
import tempfile
import zipfile

EXT_DIR = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))

def read_msg():
    raw_len = sys.stdin.buffer.read(4)
    if len(raw_len) < 4:
        return None
    msg_len = struct.unpack("<I", raw_len)[0]
    data = sys.stdin.buffer.read(msg_len)
    return json.loads(data.decode("utf-8"))

def send_msg(obj):
    encoded = json.dumps(obj).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("<I", len(encoded)))
    sys.stdout.buffer.write(encoded)
    sys.stdout.buffer.flush()

try:
    msg = read_msg()
    zip_path = msg.get("zipPath") if msg else None
    if not zip_path or not os.path.isfile(zip_path):
        send_msg({"ok": False, "error": "Downloaded ZIP file not found"})
        sys.exit(0)

    tmp_dir = tempfile.mkdtemp(prefix="muse_auto_allow_")
    try:
        with zipfile.ZipFile(zip_path, "r") as zf:
            zf.extractall(tmp_dir)

        entries = [os.path.join(tmp_dir, e) for e in os.listdir(tmp_dir)]
        dirs = [e for e in entries if os.path.isdir(e)]
        src_dir = dirs[0] if len(dirs) == 1 else tmp_dir

        for name in os.listdir(src_dir):
            if name in (".git", ".updater"):
                continue
            s = os.path.join(src_dir, name)
            d = os.path.join(EXT_DIR, name)
            if os.path.isdir(s):
                if os.path.exists(d):
                    shutil.rmtree(d)
                shutil.copytree(s, d)
            else:
                shutil.copy2(s, d)
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
        try:
            os.remove(zip_path)
        except OSError:
            pass

    send_msg({"ok": True})
except Exception as exc:
    send_msg({"ok": False, "error": str(exc)})
PY

chmod +x "$UPDATER_DIR/native-updater.py"

HOST_JSON=$(cat <<EOF
{
  "name": "com.xirus.muse_auto_allow_updater",
  "description": "Muse AI Auto Allow Self-Updater",
  "path": "$UPDATER_DIR/native-updater.py",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://$EXT_ID/"
  ]
}
EOF
)

TARGETS=(
  "$HOME/.config/BraveSoftware/Brave-Browser/NativeMessagingHosts"
  "$HOME/.config/google-chrome/NativeMessagingHosts"
  "$HOME/.config/chromium/NativeMessagingHosts"
  "$HOME/Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts"
  "$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
)

for dir in "${TARGETS[@]}"; do
  parent="$(dirname "$dir")"
  if [ -d "$parent" ]; then
    mkdir -p "$dir"
    printf "%s\n" "$HOST_JSON" > "$dir/com.xirus.muse_auto_allow_updater.json"
    echo "[OK] Registered in $dir"
  fi
done

echo ""
echo "[SUCCESS] 1-Click Self-Updater is now connected!"

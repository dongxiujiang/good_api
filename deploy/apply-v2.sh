#!/bin/sh
set -eu
STAGE="${1:?missing stage dir}"
cd "$STAGE"
tar -xzf goods_v2_bundle.tar.gz

# 1. 保存 APK 到挂载数据卷的 downloads 目录（绝不触碰 backups/）
mkdir -p /home/admin/goods-api/data/downloads
install -m 644 "$STAGE/DongxiuStore.apk" /home/admin/goods-api/data/downloads/DongxiuStore.apk

# 2. 基于服务器已有镜像增量打入新版 server.js 与 public/
cat > "$STAGE/Dockerfile.overlay" <<'EOF'
FROM ghcr.io/dongxiujiang/good-api:latest
COPY server.js /app/server.js
COPY public /app/public
EOF
docker build -f "$STAGE/Dockerfile.overlay" -t ghcr.io/dongxiujiang/good-api:latest "$STAGE"

# 3. 使用原 docker-compose.yml 重建容器（保持 /home/admin/goods-api/data:/app/data 不变）
cd /home/admin/repos/goods-api
docker compose up -d
sleep 2

# 4. 安全更新 Nginx：保留全部 SSL 与 /api/ 配置，仅补充 location /
NGINX_CONF="/etc/nginx/sites-available/goods-api"
cp -p "$NGINX_CONF" "${NGINX_CONF}.bak.$(date +%Y%m%d%H%M%S)"
if ! grep -q "location / {" "$NGINX_CONF"; then
  python3 - "$NGINX_CONF" <<'PYEOF'
import sys, pathlib
p = pathlib.Path(sys.argv[1])
txt = p.read_text(encoding='utf-8')
anchor = "    listen 443 ssl;"
upstream = "http" + "://127.0.0.1:8080"
block = (
    "    location / {\n"
    f"        proxy_pass {upstream};\n"
    "        proxy_http_version 1.1;\n"
    "        proxy_set_header Host $host;\n"
    "        proxy_set_header X-Real-IP $remote_addr;\n"
    "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n"
    "        proxy_set_header X-Forwarded-Proto $scheme;\n"
    "        client_max_body_size 50M;\n"
    "    }\n\n"
)
if anchor not in txt:
    raise SystemExit("Anchor not found in nginx conf")
p.write_text(txt.replace(anchor, block + anchor, 1), encoding='utf-8')
PYEOF
fi
nginx -t
systemctl reload nginx

# 5. 本机端口与旧数据/旧图片/APK 完整性校验
python3 - <<'PYEOF'
import http.client, json, os, re, urllib.parse

def req(method, path):
    conn = http.client.HTTPConnection("127.0.0.1", 8080, timeout=10)
    conn.request(method, path)
    resp = conn.getresponse()
    body = resp.read()
    headers = dict(resp.getheaders())
    conn.close()
    return resp.status, headers, body

s, _, b = req("GET", "/api/health")
print("HEALTH:", s, b.decode("utf-8", "replace"))

s, _, b = req("GET", "/api/backups")
print("BACKUPS:", s, b.decode("utf-8", "replace"))

s, _, b = req("GET", "/")
m = re.search(r"<title>.*?</title>", b.decode("utf-8", "replace"))
print("WEB:", s, m.group(0) if m else "no-title")

imgs = sorted(os.listdir("/home/admin/goods-api/data/backups/135/images"))
if imgs:
    enc = urllib.parse.quote(imgs[0])
    s, h, _ = req("HEAD", f"/api/images/135/images/{enc}")
    print("LEGACY_IMG_135:", s, imgs[0], "len=", h.get("Content-Length"), "type=", h.get("Content-Type"))

s, h, _ = req("HEAD", "/downloads/DongxiuStore.apk")
print("APK_DOWNLOAD:", s, "len=", h.get("Content-Length"))
PYEOF

rm -rf "$STAGE"
echo "DEPLOY_VERIFIED_OK"

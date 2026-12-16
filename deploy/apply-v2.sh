#!/bin/sh
set -eu
STAGE="${1:?missing stage dir}"
cd "$STAGE"
tar -xzf goods_v2_bundle.tar.gz

# 1. 保存新版 APK 到挂载数据卷的 downloads 目录（绝不触碰 backups/）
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

# 4. 校验容器端口、鉴权隔离、主账号旧数据/旧图片与 APK 下载
python3 - <<'PYEOF'
import http.client, json, os, re, urllib.parse

def req(method, path, body=None, headers=None):
    conn = http.client.HTTPConnection("127.0.0.1", 8080, timeout=10)
    hdrs = dict(headers or {})
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        hdrs["Content-Type"] = "application/json"
    conn.request(method, path, body=data, headers=hdrs)
    resp = conn.getresponse()
    raw = resp.read()
    rheaders = dict(resp.getheaders())
    conn.close()
    return resp.status, rheaders, raw

s, _, b = req("GET", "/api/health")
print("HEALTH:", s, b.decode("utf-8", "replace"))
assert s == 200

# 未登录访问备份与图片必须被 401 拦截
s_anon, _, _ = req("GET", "/api/backups")
print("ANON_BACKUPS_STATUS:", s_anon)
assert s_anon == 401

imgs = sorted(os.listdir("/home/admin/goods-api/data/backups/135/images"))
assert imgs, "no legacy images found"
enc = urllib.parse.quote(imgs[0])
s_anon_img, _, _ = req("HEAD", f"/api/images/135/images/{enc}")
print("ANON_IMG_STATUS:", s_anon_img)
assert s_anon_img == 401

# 使用手机号 18168868930 + 密码 dongxiu 登录
s_login, _, b_login = req("POST", "/api/auth/login", {"account": "18168868930", "password": "dongxiu"})
print("LOGIN_PHONE:", s_login)
assert s_login == 200
login_data = json.loads(b_login.decode("utf-8"))
token = login_data["data"]["token"]
user = login_data["data"]["user"]
print("USER:", user["username"], user["phone"], "stores=", len(user["stores"]))
assert user["username"] == "dongxiu" and user["phone"] == "18168868930"

# 登录后查询旧备份与旧图片必须全部正常
auth_hdr = {"Authorization": f"Bearer {token}", "X-Store-Id": user["stores"][0]["id"]}
s_bk, _, b_bk = req("GET", "/api/backups", headers=auth_hdr)
bk = json.loads(b_bk.decode("utf-8"))
print("AUTH_BACKUPS:", s_bk, [x["name"] for x in bk["data"]], "active=", bk["activeBackup"])
assert s_bk == 200 and len(bk["data"]) >= 4

s_img, h_img, _ = req("HEAD", f"/api/images/135/images/{enc}", headers=auth_hdr)
print("AUTH_LEGACY_IMG_135:", s_img, imgs[0], "len=", h_img.get("Content-Length"))
assert s_img == 200

s_web, _, b_web = req("GET", "/")
m = re.search(r"<title>.*?</title>", b_web.decode("utf-8", "replace"))
print("WEB:", s_web, m.group(0) if m else "no-title")
assert s_web == 200

s_apk, h_apk, _ = req("HEAD", "/downloads/DongxiuStore.apk")
print("APK_DOWNLOAD:", s_apk, "len=", h_apk.get("Content-Length"))
assert s_apk == 200
PYEOF

rm -rf "$STAGE"
echo "DEPLOY_V21_VERIFIED_OK"

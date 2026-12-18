const { spawn } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

async function main() {
  const sessFile = path.join(process.cwd(), 'data', 'sessions.json');
  const usersFile = path.join(process.cwd(), 'data', 'users.json');
  const hadSess = fs.existsSync(sessFile);
  const origSess = hadSess ? fs.readFileSync(sessFile, 'utf-8') : null;
  const users = fs.existsSync(usersFile) ? JSON.parse(fs.readFileSync(usersFile, 'utf-8')) : [];
  assert.ok(users.length > 0, 'Local data/users.json must have at least 1 user for auth test');

  const testTok = `dbg_test_tok_${Date.now()}`;
  const sessObj = hadSess ? JSON.parse(origSess) : {};
  sessObj[testTok] = { userId: users[0].id, createdAt: Date.now(), expiresAt: Date.now() + 60000 };
  fs.writeFileSync(sessFile, JSON.stringify(sessObj, null, 2));

  let srv = null;
  try {
    srv = spawn('node', ['server.js'], {
      env: { ...process.env, PORT: '18089' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let srvErr = '';
    srv.stderr.on('data', (d) => { srvErr += d.toString(); });
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`Server start timeout. stderr: ${srvErr}`)), 8000);
      srv.stdout.on('data', (d) => {
        if (d.toString().includes('18089')) {
          clearTimeout(t);
          resolve();
        }
      });
      srv.on('exit', (code) => {
        clearTimeout(t);
        reject(new Error(`Server exited early (${code}). stderr: ${srvErr}`));
      });
    });

    const base = 'http://127.0.0.1:18089';

    // 1. 未鉴权访问必须被拦截 (401)
    const r1 = await fetch(`${base}/api/debug/session`);
    assert.strictEqual(r1.status, 401, 'GET unauth should be 401');
    const r2 = await fetch(`${base}/api/debug/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.strictEqual(r2.status, 401, 'POST unauth should be 401');
    console.log('[PASS] 1. Unauthenticated GET/POST blocked with 401');

    const hdr = { 'Content-Type': 'application/json', Authorization: `Bearer ${testTok}` };

    // 2. 上传第 1 条（含敏感字段与 base64 图），验证自动脱敏
    const p1 = {
      sessionId: 'dbg_test_1',
      events: [
        {
          t: 10,
          cat: 'ui.click',
          msg: 'btn',
          data: {
            password: 'secret_pwd',
            token: 'secret_tok',
            apiKey: 'secret_key',
            img: `data:image/jpeg;base64,${'A'.repeat(200)}`,
          },
        },
      ],
    };
    const u1 = await fetch(`${base}/api/debug/session`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify(p1),
    });
    assert.strictEqual(u1.status, 200, 'POST #1 should be 200');
    const g1 = await (await fetch(`${base}/api/debug/session`, { headers: hdr })).json();
    const evData = g1.data.events[0].data;
    assert.strictEqual(evData.password, '[REDACTED]');
    assert.strictEqual(evData.token, '[REDACTED]');
    assert.strictEqual(evData.apiKey, '[REDACTED]');
    assert.ok(String(evData.img).startsWith('[IMAGE_BASE64_OMITTED:'));
    console.log('[PASS] 2. Upload #1 + sensitive fields & base64 image redaction verified');

    // 3. 上传第 2 条，验证覆盖清除上一次数据且目录内严格只保留 1 个文件
    const p2 = { sessionId: 'dbg_test_2', events: [{ t: 20, cat: 'vision.detect', msg: 'ok' }] };
    const u2 = await fetch(`${base}/api/debug/session`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify(p2),
    });
    assert.strictEqual(u2.status, 200, 'POST #2 should be 200');
    const g2 = await (await fetch(`${base}/api/debug/session`, { headers: hdr })).json();
    assert.strictEqual(g2.data.sessionId, 'dbg_test_2', 'Session #2 must overwrite #1');
    const files = fs.readdirSync(path.join(process.cwd(), 'data', 'debug'));
    assert.deepStrictEqual(files, ['latest_session.json'], 'Must strictly keep only 1 file');
    console.log('[PASS] 3. Upload #2 overwrote #1; data/debug contains strictly 1 file:', files);

    // 4. 超过 3MB 上限必须返回 413
    const big = { sessionId: 'dbg_big', events: [{ msg: 'x'.repeat(3200000) }] };
    const u3 = await fetch(`${base}/api/debug/session`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify(big),
    });
    assert.strictEqual(u3.status, 413, 'Oversized payload (>3MB) should be 413');
    console.log('[PASS] 4. Oversized payload (>3MB) rejected with 413');

    // 5. 顶层 debugThumbnail 白名单保留（<=240KB），超大缩略图自动丢弃
    const validThumb = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
    const uThumbOk = await fetch(`${base}/api/debug/session`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ sessionId: 'dbg_thumb_ok', debugThumbnail: validThumb, events: [] }),
    });
    assert.strictEqual(uThumbOk.status, 200);
    const gThumbOk = await (await fetch(`${base}/api/debug/session`, { headers: hdr })).json();
    assert.strictEqual(gThumbOk.data.debugThumbnail, validThumb, 'Valid debugThumbnail must be preserved');

    const hugeThumb = 'data:image/jpeg;base64,' + 'A'.repeat(260 * 1024);
    const uThumbBig = await fetch(`${base}/api/debug/session`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ sessionId: 'dbg_thumb_big', debugThumbnail: hugeThumb, events: [] }),
    });
    assert.strictEqual(uThumbBig.status, 200);
    const gThumbBig = await (await fetch(`${base}/api/debug/session`, { headers: hdr })).json();
    assert.strictEqual(gThumbBig.data.debugThumbnail, undefined, 'Oversized debugThumbnail (>240KB) must be dropped');
    console.log('[PASS] 5. debugThumbnail whitelist (<=240KB) & oversized drop verified');

    // 6. 顶层 debugResultShot 白名单保留（<=360KB），超大结果长图自动丢弃
    const validShot = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
    const uShotOk = await fetch(`${base}/api/debug/session`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ sessionId: 'dbg_shot_ok', debugResultShot: validShot, events: [] }),
    });
    assert.strictEqual(uShotOk.status, 200);
    const gShotOk = await (await fetch(`${base}/api/debug/session`, { headers: hdr })).json();
    assert.strictEqual(gShotOk.data.debugResultShot, validShot, 'Valid debugResultShot must be preserved');

    const hugeShot = 'data:image/jpeg;base64,' + 'B'.repeat(380 * 1024);
    const uShotBig = await fetch(`${base}/api/debug/session`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ sessionId: 'dbg_shot_big', debugResultShot: hugeShot, events: [] }),
    });
    assert.strictEqual(uShotBig.status, 200);
    const gShotBig = await (await fetch(`${base}/api/debug/session`, { headers: hdr })).json();
    assert.strictEqual(gShotBig.data.debugResultShot, undefined, 'Oversized debugResultShot (>360KB) must be dropped');
    console.log('[PASS] 6. debugResultShot whitelist (<=360KB) & oversized drop verified');

    // 7. DELETE 清除后 GET 返回 null
    const d1 = await fetch(`${base}/api/debug/session`, { method: 'DELETE', headers: hdr });
    assert.strictEqual(d1.status, 200);
    const g3 = await (await fetch(`${base}/api/debug/session`, { headers: hdr })).json();
    assert.strictEqual(g3.data, null);
    console.log('[PASS] 7. DELETE cleared debug session cleanly');
  } finally {
    if (srv) srv.kill();
    if (hadSess) fs.writeFileSync(sessFile, origSess);
    else if (fs.existsSync(sessFile)) fs.unlinkSync(sessFile);
  }
}

main().catch((e) => {
  console.error('[FAIL]', e);
  process.exit(1);
});

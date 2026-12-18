const AdmZip = require('adm-zip');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const distDir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'web', 'dist'));
const outDir = path.resolve(process.argv[3] || path.join(__dirname, '..', 'bundled-apk'));
const baseVersion = process.env.APP_VERSION || '2.3.9';
const commit = (process.env.GITHUB_SHA || process.env.BUILD_COMMIT || '').slice(0, 7);

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error(`[ota] distDir missing index.html: ${distDir}`);
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });

const zip = new AdmZip();
zip.addLocalFolder(distDir);
const zipPath = path.join(outDir, 'web-bundle.zip');
zip.writeZip(zipPath);

const buf = fs.readFileSync(zipPath);
const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
const shortHash = sha256.slice(0, 8);
const version = `${baseVersion}+${commit || shortHash}`;

const meta = {
  version,
  nativeVersion: baseVersion,
  commit: commit || shortHash,
  sha256,
  size: buf.length,
  builtAt: new Date().toISOString(),
  notes: process.env.OTA_NOTES || '新增单条覆盖式调试模式：开启录制全量操作与识图/模型日志，关闭自动上传并清除上一次记录',
};

fs.writeFileSync(path.join(outDir, 'ota-meta.json'), JSON.stringify(meta, null, 2), 'utf-8');
console.log(`[ota] packed ${zipPath} (${buf.length} bytes, version=${version}, sha256=${shortHash})`);

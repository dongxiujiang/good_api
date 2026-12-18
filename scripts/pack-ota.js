const AdmZip = require('adm-zip');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const distDir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'web', 'dist'));
const outDir = path.resolve(process.argv[3] || path.join(__dirname, '..', 'bundled-apk'));
const baseVersion = process.env.APP_VERSION || '2.3.2';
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
  notes: process.env.OTA_NOTES || '修复点击离线大模型误传事件对象导致提示未下载、修复在线AI漏传店铺ID、新增逐件精修实时进度条与图片/向量库内存性能优化',
};

fs.writeFileSync(path.join(outDir, 'ota-meta.json'), JSON.stringify(meta, null, 2), 'utf-8');
console.log(`[ota] packed ${zipPath} (${buf.length} bytes, version=${version}, sha256=${shortHash})`);

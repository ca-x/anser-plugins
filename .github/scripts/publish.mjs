// Publish only signed extension data from the public Anser release. The repo
// needs no signing key, cross-repository write token or executable build step.
import { execFileSync } from 'node:child_process';
import { strict as assert } from 'node:assert';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const git = (...args) => execFileSync('git', args, { maxBuffer: 16 * 1024 * 1024 });
const text = (...args) => git(...args).toString().trim();
const key = createPublicKey({
  key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(readFileSync('keys/manifest.pub', 'utf8').trim(), 'base64').toString('base64url') },
  format: 'jwk',
});
const source = text('rev-parse', 'FETCH_HEAD^{commit}');
const state = JSON.parse(git('show', `${source}:state.json`));
assert(Number.isSafeInteger(state.hostBuild) && state.hostBuild > 0);
const parent = text('for-each-ref', '--format=%(objectname)', 'refs/remotes/origin/nsh-updates');
const names = ['statistics', 'blink1', 'lazycat', 'palette', 'reader', 'draft', 'questions', 'player'];
const files = [];
for (const name of names) {
  const dir = `host-${state.hostBuild}/${name}`;
  const id = `io.github.cax.anser.${name}`;
  const entry = state.addons[name];
  const build = entry.build;
  assert(Number.isSafeInteger(build) && build > 0);
  assert.match(entry.source, /^[0-9a-f]{40}$/);
  git('merge-base', '--is-ancestor', entry.source, 'HEAD');
  const config = JSON.parse(git('show', `${entry.source}:addons/${name}/nsh.json`));
  assert.equal(config.id, id);
  assert.equal(config.build, build);
  function file(basename) {
    const path = `${dir}/${basename}`;
    const blob = text('rev-parse', `${source}:${path}`);
    files.push({ path, blob });
    return git('cat-file', 'blob', blob);
  }
  const bytes = file('latest.json');
  const signature = Buffer.from(file('latest.json.sig').toString().trim(), 'base64');
  assert(verify(null, Buffer.concat([Buffer.from('nsh-updater-manifest\0'), bytes]), key, signature));
  const manifest = JSON.parse(bytes);
  const pkg = manifest.package;
  assert.equal(manifest.id, id);
  assert.equal(pkg.build, build);
  assert.equal(pkg.version, config.version);
  const filename = `${id}-${build}.nshpkg`;
  assert.equal(pkg.url, `https://raw.githubusercontent.com/ca-x/anser-plugins/nsh-updates/${dir}/${filename}`);
  const data = file(filename);
  assert.equal(pkg.size, data.length);
  assert.equal(pkg.sha256, createHash('sha256').update(data).digest('hex'));
  if (parent && text('ls-tree', '--name-only', parent, `${dir}/latest.json`)) {
    const old = JSON.parse(git('show', `${parent}:${dir}/latest.json`)).package;
    assert(build > old.build || (build === old.build && pkg.sha256 === old.sha256), 'Rollback or conflicting package');
  }
  console.log(`${dir}: ${config.version} (${build}) verified`);
}

// Preserve historical packages for clients that already downloaded a manifest.
const scratch = mkdtempSync(join(tmpdir(), 'anser-plugins-'));
try {
  process.env.GIT_INDEX_FILE = join(scratch, 'index');
  if (parent) git('read-tree', parent);
  for (const {path, blob} of files) git('update-index', '--add', '--cacheinfo', '100644', blob, path);
  const tree = text('write-tree');
  if (!parent || tree !== text('rev-parse', `${parent}^{tree}`)) {
    const commit = text('-c', 'user.name=github-actions', '-c', 'user.email=github-actions@users.noreply.github.com',
      'commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', `Publish official extensions from ca-x/anser@${source}`);
    git('push', 'origin', `${commit}:refs/heads/nsh-updates`);
  }
} finally {
  rmSync(scratch, {recursive: true, force: true});
}

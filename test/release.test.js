'use strict';
// Release-script helpers only. This NEVER runs a release and never touches the network.
const assert = require('assert'); const R = require('../scripts/release'); let n = 0; const eq = (a, b) => { assert.deepStrictEqual(a, b); n++; };
for (const u of ['https://github.com/chrifi48/mymoney.git', 'https://github.com/chrifi48/mymoney', 'git@github.com:chrifi48/mymoney.git']) eq(R.remoteOk(u), true);
for (const u of ['https://github.com/chrifi48/ecoleplatform.git', 'https://github.com/other/mymoney.git', '', 'https://evil.com/chrifi48/mymoney.git', 'https://github.com/chrifi48/mymoney.git.evil']) eq(R.remoteOk(u), false);
eq(R.bump('1.5.0', 'patch'), '1.5.1'); eq(R.bump('1.5.9', undefined), '1.5.10'); eq(R.bump('1.5.3', 'minor'), '1.6.0'); eq(R.bump('1.5.3', 'major'), '2.0.0'); eq(R.bump('1.5.3', '1.9.0'), '1.9.0');
eq(R.isVersion('1.5.0'), true); eq(R.isVersion('1.5'), false); eq(R.isVersion('v1.5.0'), false);
eq(R.notesFrom('intro\n# CHANGES - A\nline1\n\n## sub\nx\n# CHANGES - B\nold\n'), '# CHANGES - A\nline1\n\n## sub\nx');
eq(R.notesFrom('no heading'), '');
eq(R.assetsFor('1.5.0'), ['MyMoney-Setup-1.5.0.exe', 'MyMoney-Setup-1.5.0.exe.blockmap', 'latest.yml']);
// the token must never be in the script or in the project files
const fs = require('fs'); const src = fs.readFileSync(__dirname + '/../scripts/release.js', 'utf8');
assert.ok(/process\.env\.GH_TOKEN/.test(src) && !/(ghp_|github_pat_)[A-Za-z0-9]{10}/.test(src)); n += 2;
console.log(`release helpers ok: ${n} checks`);

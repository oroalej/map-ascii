// One round, before and after in the order B A A B. Usage: node round.cjs <port of before> <port of after> [1080|window]
// Both ports serve a finished static export. To stop: put a file named STOP beside this one, or end this process.
const { spawnSync } = require('child_process'), fs = require('fs'), path = require('path');
const [, , before, after, size = '1080'] = process.argv, stop = path.join(__dirname, 'STOP');
if (!before || !after) { console.error('two ports, please'); process.exit(1); }
const run = (build, port, more, env = {}) => {
  if (fs.existsSync(stop)) { console.log('stopped'); process.exit(0); }
  console.log('##', new Date().toISOString(), build, more.join(' '));
  const { status } = spawnSync(process.execPath, [path.join(__dirname, 'pc-night.cjs'), size, ...more], { stdio: 'inherit', windowsHide: true, env: { ...process.env, ...env, BUILD: build, ORIGIN: `http://localhost:${port}` } });
  if (status) process.exit(status);
};
run('before', before, ['all', 'warm'], { WARM: '1' });
run('after', after, ['all', 'warm'], { WARM: '1' });
[['before', before], ['after', after], ['after', after], ['before', before]].forEach(([build, port], i) => run(build, port, ['all', `${i + 1}-${build}`]));

import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const serverProc = spawn(npmCmd, ['run', 'server'], { stdio: 'inherit', shell: isWin });
const clientProc = spawn(npmCmd, ['run', 'dev'], { stdio: 'inherit', shell: isWin });

function shutdown(code = 0) {
  serverProc.kill('SIGTERM');
  clientProc.kill('SIGTERM');
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

serverProc.on('exit', (code) => {
  if (code && code !== 0) shutdown(code);
});
clientProc.on('exit', (code) => {
  if (code && code !== 0) shutdown(code);
});

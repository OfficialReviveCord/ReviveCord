import dotenv from 'dotenv';
import { spawn } from 'node:child_process';
import console from 'node:console';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

dotenv.config({ quiet: true });

if (!process.env.TUNNEL_TOKEN) {
  console.error('Set TUNNEL_TOKEN in .env before starting the Cloudflare Tunnel.');
  process.exit(1);
}

const localCloudflared = join(homedir(), '.local', 'bin', 'cloudflared');
const executable = existsSync(localCloudflared) ? localCloudflared : 'cloudflared';
const tunnel = spawn(executable, ['tunnel', '--no-autoupdate', 'run'], {
  env: process.env,
  stdio: 'inherit',
});

tunnel.on('error', (error) => {
  console.error(`Unable to start cloudflared: ${error.message}`);
  process.exitCode = 1;
});

tunnel.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exitCode = code ?? 1;
});

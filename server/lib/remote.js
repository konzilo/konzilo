// A throwaway server as the server test reaches it: by SSH, as root, with a key made for the run
// and a list of known hosts of its own, which takes the server's key the first time it is met, the
// server being new. What a command says goes to the run's log, and the end of it into the error of
// a command that fails.

import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { connect } from 'node:net';

import { keptTunnel } from './kept-tunnel.js';

const wait = (ms) => new Promise((go) => setTimeout(go, ms));

// `address`: the server's. `key`: the private key's file. `knownHosts`: a file of the run's own.
// `log`: the file every command's output is appended to.
export function remoteServer({ address, key, knownHosts, log }) {
  const options = ['-i', key, '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', `UserKnownHostsFile=${knownHosts}`, '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15', '-o', 'LogLevel=ERROR'];
  const note = (text) => appendFileSync(log, text);
  // The forwards `forwards` over SSH, opened again where the connection is cut.
  const forwarding = (forwards, which, clear) => keptTunnel(
    () => spawn('ssh', [...options, '-N', '-o', 'ExitOnForwardFailure=yes', ...forwards, `root@${address}`], { stdio: 'ignore' }),
    { clear, log: (text) => note(`\n# ${new Date().toISOString()} the tunnel ${which} ${address} ${text}\n`) },
  );

  // Runs `script` by bash on the server, with `input` on its standard input where given, a stream
  // or a string: what it printed, or an error with its end where it fails.
  const run = (script, { input, quiet = false } = {}) => new Promise((resolve, reject) => {
    if (!quiet) note(`\n$ ${script.split('\n')[0].slice(0, 200)}\n`);
    // The script as base64, which no shell between reads otherwise, so that standard input is free.
    const encoded = Buffer.from(`set -euo pipefail\n${script}`, 'utf8').toString('base64');
    const child = spawn('ssh', [...options, `root@${address}`, `bash -c "$(printf %s ${encoded} | base64 -d)"`], { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    child.stdout.on('data', (chunk) => {
      out.push(chunk);
      if (!quiet) note(chunk.toString('utf8'));
    });
    child.stderr.on('data', (chunk) => {
      err.push(chunk);
      if (!quiet) note(chunk.toString('utf8'));
    });
    child.on('error', reject);
    child.on('close', (status) => {
      const said = Buffer.concat(out).toString('utf8');
      if (status === 0) return resolve(said);
      const tail = `${said}${Buffer.concat(err).toString('utf8')}`.slice(-4000);
      return reject(new Error(`on the server, ${script.split('\n')[0].slice(0, 120)}: ${status}\n${tail}`));
    });
    if (input === undefined) child.stdin.end();
    else if (typeof input === 'string' || Buffer.isBuffer(input)) child.stdin.end(input);
    else input.pipe(child.stdin);
  });

  return {
    address,
    run,
    // The command and its arguments that run one more argument, a line of shell, on the server.
    asOperator: ['ssh', ...options, `root@${address}`],
    // Waits until the server lets the key in, as a new server does once it has booted.
    async reachable(within = 300_000) {
      const deadline = Date.now() + within;
      for (;;) {
        try {
          await run('true', { quiet: true });
          return;
        } catch (error) {
          if (Date.now() > deadline) throw new Error(`the server at ${address} let no one in within ${within / 1000} s: ${error.message}`);
          await wait(5000);
        }
      }
    },
    // Writes `text` to `path` on the server, with `mode`.
    write: (path, text, mode = '0644') => run(`umask 077; mkdir -p "$(dirname ${JSON.stringify(path)})"; cat > ${JSON.stringify(path)}; chmod ${mode} ${JSON.stringify(path)}`, { input: text, quiet: true }),
    // Forwards each of `ports`, { local: remote }, from the loopback here to the server's own
    // loopback, until the returned close() is called, opened again where the connection is cut.
    async tunnel(ports) {
      const forwards = Object.entries(ports).flatMap(([local, remote]) => ['-L', `127.0.0.1:${local}:127.0.0.1:${remote}`]);
      const tunnel = forwarding(forwards, 'to');
      const open = (port) => new Promise((resolve) => {
        const socket = connect({ host: '127.0.0.1', port: Number(port) });
        socket.once('connect', () => {
          socket.destroy();
          resolve(true);
        });
        socket.once('error', () => resolve(false));
      });
      for (let tries = 0; tries < 60; tries += 1) {
        if (tunnel.ended()) throw new Error(`the tunnel to ${address} ended at once`);
        if ((await Promise.all(Object.keys(ports).map(open))).every(Boolean)) {
          tunnel.keep();
          return { close: tunnel.close };
        }
        await wait(500);
      }
      tunnel.close();
      throw new Error(`the tunnel to ${address} did not open`);
    },
    // Forwards each of `ports`, { remote: local }, from the server's own loopback to the loopback
    // here, until the returned close() is called, so that the server reaches what runs here, such
    // as the registry the test pushes the images it releases to.
    async reverse(ports) {
      const forwards = Object.entries(ports).flatMap(([remote, local]) => ['-R', `127.0.0.1:${remote}:127.0.0.1:${local}`]);
      // The server holds the ports of one that was cut until it finds that nobody is there.
      const holders = Object.keys(ports).map((port) => `ss -Hltnp 'sport = :${port}' | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u | xargs -r kill || true`).join('\n');
      const tunnel = forwarding(forwards, 'from', () => run(holders, { quiet: true }));
      const opened = Object.keys(ports).map((port) => `(exec 3<>/dev/tcp/127.0.0.1/${port}) 2>/dev/null`).join(' && ');
      for (let tries = 0; tries < 60; tries += 1) {
        if (tunnel.ended()) throw new Error(`the tunnel from ${address} ended at once`);
        if (await run(opened, { quiet: true }).then(() => true, () => false)) {
          tunnel.keep();
          return { close: tunnel.close };
        }
        await wait(500);
      }
      tunnel.close();
      throw new Error(`the tunnel from ${address} did not open`);
    },
  };
}

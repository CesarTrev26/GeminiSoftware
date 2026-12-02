// Local PostgreSQL 17 for development, without Docker or an installer
// (binaries from the embedded-postgres packages):
//
//   npm run db:dev        (leave it running; Ctrl+C stops it)
//   npx prisma migrate deploy   (first time: creates the database and tables)
//
// Connection string for .env:
//   DATABASE_URL="postgresql://postgres:postgres@localhost:5434/gemini"
//
// Port 5434 so it never collides with an installed PostgreSQL (5432/5433).
// The data lives outside the repository (%LOCALAPPDATA%\gemini-software\pgdata
// on Windows, ~/.local/share/gemini-software/pgdata elsewhere) so OneDrive or
// Dropbox never sync a live database. Override with DEV_DB_PORT / DEV_DB_DIR.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const port = Number(process.env.DEV_DB_PORT || 5434);
const defaultBase =
  process.platform === 'win32'
    ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    : process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
const dataDir = asciiPath(path.resolve(process.env.DEV_DB_DIR || path.join(defaultBase, 'gemini-software', 'pgdata')), true);

const platform = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[process.platform];
const binaries = await import(`@embedded-postgres/${platform}-${os.arch()}`).catch(() => {
  console.error(`No bundled PostgreSQL for ${process.platform}-${os.arch()}. Install PostgreSQL 17 and point DATABASE_URL at it.`);
  process.exit(1);
});
// PostgreSQL writes its own install path into SQL during initdb, so a path
// such as C:\Users\JOSÉ\… breaks a UTF-8 cluster. Use the short 8.3 form.
const binDir = asciiPath(path.dirname(binaries.postgres), false);
const exe = (name) => path.join(binDir, path.basename(binaries[name]));

/**
 * Returns `dir` when it is plain ASCII; on Windows, its short 8.3 name
 * otherwise (C:\Users\CESART~1\…). `create` makes the folder first, since
 * only existing folders have a short name.
 */
function asciiPath(dir, create) {
  if (/^[\x20-\x7e]*$/.test(dir)) return dir;
  if (process.platform === 'win32') {
    if (create) fs.mkdirSync(dir, { recursive: true });
    const short = execFileSync('cmd.exe', ['/d', '/s', '/c', `"for %A in ("${dir}") do @echo %~sA"`], {
      encoding: 'utf8',
      windowsVerbatimArguments: true,
    }).trim();
    if (/^[\x20-\x7e]+$/.test(short)) return short;
  }
  console.error(`This path has non-ASCII characters, which PostgreSQL cannot use: ${dir}`);
  console.error('Set DEV_DB_DIR to a plain folder, e.g. C:\\pgdata\\gemini');
  process.exit(1);
}

function initialise() {
  console.log(`Creating the local database cluster in ${dataDir} (first run)…`);
  const pwfile = path.join(os.tmpdir(), `gemini-pg-${process.pid}.pw`);
  fs.writeFileSync(pwfile, 'postgres\n');
  try {
    // UTF-8 like Railway; without it Windows picks WIN1252 and emoji fail
    execFileSync(
      exe('initdb'),
      ['-D', dataDir, '-U', 'postgres', `--pwfile=${pwfile}`, '-A', 'scram-sha-256', '-E', 'UTF8', '--no-locale'],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
  } catch (error) {
    console.error(String(error.stderr || error.message));
    process.exit(1);
  } finally {
    fs.rmSync(pwfile, { force: true });
  }
}

if (!fs.existsSync(path.join(dataDir, 'PG_VERSION'))) initialise();

// Already started from another terminal (or the VS Code task): nothing to do
try {
  execFileSync(exe('pg_ctl'), ['status', '-D', dataDir], { stdio: 'ignore' });
  console.log(`PostgreSQL already running (data: ${dataDir})`);
  console.log(`DATABASE_URL="postgresql://postgres:postgres@localhost:${port}/gemini"`);
  process.exit(0);
} catch {
  // not running: start it below
}

const server = spawn(exe('postgres'), ['-D', dataDir, '-p', String(port), '-c', 'listen_addresses=localhost'], {
  stdio: ['ignore', 'ignore', 'pipe'],
});
let log = '';
let ready = false;
server.stderr.on('data', (chunk) => {
  const text = chunk.toString();
  if (!ready) {
    log += text;
    if (log.includes('ready to accept connections')) {
      ready = true;
      log = '';
      console.log(`PostgreSQL ready on port ${port} (data: ${dataDir})`);
      console.log(`DATABASE_URL="postgresql://postgres:postgres@localhost:${port}/gemini"`);
    }
  } else if (/\b(FATAL|PANIC)\b/.test(text)) {
    process.stderr.write(text);
  }
});
server.on('exit', (code) => {
  if (!ready) {
    console.error(log.trim());
    console.error(`PostgreSQL did not start (exit ${code}). Is port ${port} in use? Try DEV_DB_PORT=5435 npm run db:dev`);
  }
  process.exit(code ?? 0);
});

const stop = () => {
  console.log('\nStopping PostgreSQL…');
  try {
    execFileSync(exe('pg_ctl'), ['stop', '-D', dataDir, '-m', 'fast', '-w'], { stdio: 'ignore' });
  } catch {
    server.kill();
  }
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

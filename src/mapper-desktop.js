'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { sensitiveFile } = require('./mapper-sources');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const run = promisify(execFile);
const MAX_BYTES = 3 * 1024 * 1024;
const MAX_FILE = 256 * 1024;
const OMIT = new Set(['.git', 'node_modules', '.clasp.json', '.clasprc.json']);

// Tokens and one-time sign-in codes. The output of a command is never logged, because "gh auth token" prints the token.
const SECRET = /\b(?:gh[a-z]_\w+|github_pat_\w+|[A-Z0-9]{4}-[A-Z0-9]{4})\b/g;
let logCommand = () => {};
const onGithubCommand = listener => { logCommand = listener; };

async function gh(args, timeout = 90000, signal) {
  const env = { ...process.env, GH_PROMPT_DISABLED: '1' };
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  const command = 'gh ' + args.join(' ');
  try {
    const result = await run('gh', args, { windowsHide: true, timeout, signal, env, encoding: 'utf8' });
    logCommand(command + ': done', 'success');
    return result;
  } catch (error) {
    const reason = error.code === 'ENOENT' ? 'GitHub CLI is not installed' : signal?.aborted ? 'canceled' :
      String(error.stderr || error.message).trim().replace(SECRET, '[hidden]');
    logCommand(command + ': ' + reason, 'error');
    throw error;
  }
}

async function ghToken() {
  try {
    const { stdout } = await gh(['auth', 'token', '--hostname', 'github.com']);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function signInGithub(signal) {
  try {
    await gh(['auth', 'login', '--hostname', 'github.com', '--web', '--clipboard',
      '--git-protocol', 'https', '--skip-ssh-key'], 180000, signal);
  } catch (error) {
    if (signal?.aborted || error.code === 'ABORT_ERR') {
      throw Object.assign(new Error('GitHub sign-in canceled.'), { code:'GITHUB_SIGN_IN_CANCELED' });
    }
    if (error.code === 'ENOENT') throw new Error('Install GitHub CLI, then retry or use a GitHub token in ClaspUI.');
    throw new Error('GitHub sign-in did not complete. Retry or use a GitHub token in ClaspUI.');
  }
}

// GitHub CLI before 2.40 has one account and no --user option.
async function signOutGithub(login) {
  const command = ['auth', 'logout', '--hostname', 'github.com'];
  try {
    await gh(login ? [...command, '--user', login] : command).catch(error => {
      if (!/unknown flag/.test(error.stderr)) throw error;
      return gh(command);
    });
  } catch {
    throw new Error('GitHub CLI could not log out. Try again.');
  }
}

async function readWorkingFile(absolute, limit) {
  const before = await fs.lstat(absolute);
  if (!before.isFile()) return { omitted:'unsupported' };
  if (before.size > limit) return { omitted:'size limit' };
  const handle = await fs.open(absolute,'r');
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || before.dev !== opened.dev || before.ino !== opened.ino) return { omitted:'unavailable' };
    if (opened.size > limit) return { omitted:'size limit' };
    const buffer = Buffer.alloc(limit+1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer,length,buffer.length-length,length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > limit) return { omitted:'size limit' };
    const bytes = buffer.subarray(0,length);
    if (bytes.includes(0)) return { omitted:'binary' };
    try { return { source:new TextDecoder('utf-8',{fatal:true}).decode(bytes),length }; }
    catch { return { omitted:'binary' }; }
  } finally { await handle.close(); }
}

async function localFiles(root) {
  const files = [];
  let bytes = 0;

  async function visit(dir, prefix = '') {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (!prefix) throw error;
      files.push({ path: prefix, omitted: 'unavailable' });
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (OMIT.has(entry.name)) continue;
      const relative = prefix + entry.name;
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await visit(absolute, relative + '/');
        continue;
      }
      let source;
      let omitted;
      if (sensitiveFile(relative)) omitted = 'credential file';
      else if (entry.isFile()) {
        try {
          const result = await readWorkingFile(absolute,Math.min(MAX_FILE,MAX_BYTES-bytes));
          source = result.source;
          omitted = result.omitted;
          bytes += result.length || 0;
        } catch {
          omitted = 'unavailable';
        }
      } else omitted = 'unsupported';
      files.push({ path: relative, source, omitted });
      if (files.length > 20000) throw new Error('This folder contains more than 20,000 entries. Choose a smaller folder.');
    }
  }

  await visit(root);
  return files;
}

module.exports = { onGithubCommand, ghToken, signInGithub, signOutGithub, localFiles };


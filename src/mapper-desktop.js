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

async function gh(args, timeout = 90000) {
  const env = { ...process.env, GH_PROMPT_DISABLED: '1' };
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  return run('gh', args, { windowsHide: true, timeout, env, encoding: 'utf8' });
}

async function ghToken() {
  try {
    const { stdout } = await gh(['auth', 'token', '--hostname', 'github.com']);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function signInGithub() {
  try {
    await gh(['auth', 'login', '--hostname', 'github.com', '--web', '--clipboard',
      '--git-protocol', 'https', '--skip-ssh-key'], 180000);
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('Install GitHub CLI, then retry or use a GitHub token in ClaspUI.');
    throw new Error('GitHub sign-in did not complete. Retry or use a GitHub token in ClaspUI.');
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

module.exports = { ghToken, signInGithub, localFiles };


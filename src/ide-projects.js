'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function projectConfig(folder) {
  try {
    const filename = path.join(folder, '.clasp.json');
    if (!fs.lstatSync(filename).isFile()) return null;
    return JSON.parse(fs.readFileSync(filename, 'utf8'));
  } catch {
    return null;
  }
}

function findLocalProject(backupDir, scriptId, preferredName) {
  if (!fs.existsSync(backupDir)) return null;
  const entries = fs.readdirSync(backupDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !entry.name.startsWith('.claspui-editor-'));
  const matches = [];
  for (const entry of entries) {
    const folder = path.join(backupDir, entry.name);
    if (projectConfig(folder)?.scriptId === scriptId && fs.readdirSync(folder, { withFileTypes: true }).some(file =>
      file.isFile() && !file.name.startsWith('.') && file.name !== '_claspui_info.json' && /\.(?:[gj]s|ts|html|css|json)$/i.test(file.name))) {
      matches.push({ folder, modified: fs.statSync(folder).mtimeMs });
    }
  }
  return matches.find(match => path.basename(match.folder) === preferredName)?.folder ||
    matches.sort((a, b) => b.modified - a.modified || a.folder.localeCompare(b.folder))[0]?.folder || null;
}

async function stageProject(backupDir, name, scriptId, { clone, finish, signal }) {
  signal.throwIfAborted();
  if (!name || name !== path.basename(name) || name === '.' || name === '..') throw new Error('Invalid backup folder name.');
  fs.mkdirSync(backupDir, { recursive: true });
  const root = fs.realpathSync(backupDir);
  const stage = fs.mkdtempSync(path.join(root, '.claspui-editor-'));
  const work = path.join(stage, 'project');
  try {
    fs.mkdirSync(work);
    const result = await clone(scriptId, work, signal);
    signal.throwIfAborted();
    if (!result.success) throw new Error(result.error || 'Could not download this Apps Script project.');
    if (!result.codeFiles?.some(file => !file.startsWith('.'))) throw new Error('The project did not contain editable files.');
    const config = projectConfig(work);
    if (config?.scriptId !== scriptId) throw new Error('The downloaded files do not match the requested project.');
    if (config.rootDir && path.isAbsolute(config.rootDir)) {
      if (path.resolve(config.rootDir) !== work) throw new Error('The downloaded project points outside its workspace.');
      fs.writeFileSync(path.join(work, '.clasp.json'), JSON.stringify({ ...config, rootDir: '.' }, null, 2), 'utf8');
    }
    await finish(work, result);
    // Let pending cancellation IPC run before publishing the completed folder.
    await new Promise(resolve => setImmediate(resolve));
    signal.throwIfAborted();
    const fallback = path.join(root, `${name}-${randomUUID().slice(0, 8)}`);
    // Keep title collisions and existing backups out of the pull destination.
    const preferred = path.join(root, name);
    const destination = fs.existsSync(preferred) ? fallback : preferred;
    fs.renameSync(work, destination);
    return destination;
  } finally {
    const pending = fs.realpathSync(stage);
    if (pending === stage && path.dirname(pending) === root && path.basename(pending).startsWith('.claspui-editor-')) {
      fs.rmSync(pending, { recursive: true, force: true });
    }
  }
}

module.exports = { findLocalProject, stageProject };

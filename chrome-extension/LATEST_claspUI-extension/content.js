/**
 * ClaspUI toolbar for the Apps Script editor.
 * Watch client-side navigation and detach page and message handlers when leaving an editor.
 */

(() => {
  'use strict';

  const extension = globalThis.browser ?? chrome;

  const EDITOR_URL_RE = /^\/(?:u\/\d+\/)?home\/projects\/([a-zA-Z0-9_-]+)\/edit(?:\/|$)/;
  let activeScriptId = null;
  let disposeEditor;

  function checkLocation() {
    const scriptId = location.pathname.match(EDITOR_URL_RE)?.[1] ?? null;
    if (scriptId === activeScriptId) return;
    disposeEditor?.();
    document.getElementById('claspui-ext-root')?.remove();
    document.getElementById('claspui-modal-backdrop')?.remove();
    activeScriptId = scriptId;
    disposeEditor = scriptId ? init(scriptId) : undefined;
  }

  const poll = setInterval(() => {
    if (!extension.runtime?.id) {
      clearInterval(poll);
      disposeEditor?.();
      document.getElementById('claspui-ext-root')?.remove();
      document.getElementById('claspui-modal-backdrop')?.remove();
      return;
    }
    checkLocation();
  }, 500);
  checkLocation();

  function init(SCRIPT_ID) {
    const listeners = new AbortController();
    const state = { repos: [], selectedRepo: null, selectedBranch: null };

    // ------------------------------------------------------------------
    // MESSAGING
    // ------------------------------------------------------------------

    async function sendMsg(action, data = {}) {
      try {
        if (!extension.runtime?.id) throw new Error('Extension was reloaded. Refresh this page.');
        const response = await extension.runtime.sendMessage({ action, ...data });
        return response ?? { success: false, error: 'No response from ClaspUI.' };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }

    async function requireGoogle(button, status) {
      let result = await sendMsg('gas:status');
      if (result.code === 'AUTH_REQUIRED' && button.isConnected) {
        button.textContent = 'Waiting for Google sign-in...';
        status.textContent = 'Complete Google sign-in in the browser window.';
        result = await sendMsg('gas:connect');
      }
      if (!result.success) throw new Error(result.error);
      if (!button.isConnected) throw new Error('This dialog was closed.');
    }

    // ------------------------------------------------------------------
    // SVG ICONS
    // ------------------------------------------------------------------

    const ICONS = {
      download: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><polyline points="7 10 12 15 17 10" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="12" y1="15" x2="12" y2="3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      upload: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><polyline points="17 8 12 3 7 8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><line x1="12" y1="3" x2="12" y2="15" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      format: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4 7h16M4 12h10M4 17h12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      githubPush: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" fill="currentColor"/><path d="M8 17l4-4 4 4" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      githubPull: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" fill="currentColor"/><path d="M8 13l4 4 4-4" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      folder: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    };

    // ------------------------------------------------------------------
    // BUTTON CREATION
    // ------------------------------------------------------------------

    function createGasStyleButton(id, svgIcon, label, tooltipText, onClick) {
      const wrapper = document.createElement('div');
      wrapper.className = 'RO63ad claspui-gas-wrapper';
      wrapper.setAttribute('data-tt', tooltipText);
      const innerDiv = document.createElement('div');
      innerDiv.setAttribute('jsslot', '');
      const touchWrapper = document.createElement('div');
      touchWrapper.className = 'VfPpkd-dgl2Hf-ppHlrf-sM5MNb';
      touchWrapper.setAttribute('data-is-touch-wrapper', 'true');
      const btn = document.createElement('button');
      btn.id = id;
      btn.className = 'VfPpkd-LgbsSe VfPpkd-LgbsSe-OWXEXe-dgl2Hf LjDxcd XhPA0b LQeN7 IVKqHd DOZNHf VieVBd claspui-gas-btn';
      btn.setAttribute('aria-label', tooltipText);
      const ripple1 = document.createElement('div'); ripple1.className = 'VfPpkd-Jh9lGc';
      const ripple2 = document.createElement('div'); ripple2.className = 'VfPpkd-J1Ukfc-LhBDec';
      const ripple3 = document.createElement('div'); ripple3.className = 'VfPpkd-RLmnJb';
      const iconSpan = document.createElement('span');
      iconSpan.className = 'claspui-icon-container';
      iconSpan.innerHTML = svgIcon;
      const labelSpan = document.createElement('span');
      labelSpan.className = 'VfPpkd-vQzf8d';
      labelSpan.textContent = label;
      btn.appendChild(ripple1); btn.appendChild(ripple2); btn.appendChild(ripple3);
      btn.appendChild(iconSpan); btn.appendChild(labelSpan);
      btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); onClick(); });
      touchWrapper.appendChild(btn); innerDiv.appendChild(touchWrapper); wrapper.appendChild(innerDiv);
      return wrapper;
    }

    function createGasSeparator() {
      const sep = document.createElement('div');
      sep.className = 'claspui-gas-separator';
      return sep;
    }

    // ------------------------------------------------------------------
    // BUTTON INJECTION
    // ------------------------------------------------------------------

    function injectButtons() {
      if (document.getElementById('claspui-ext-root')) return false;
      const instk = document.querySelector('.INSTk');
      if (!instk) return false;
      const toolbarSection = instk.parentElement;
      if (!toolbarSection) return false;

      const container = document.createElement('div');
      container.id = 'claspui-ext-root';
      container.className = 'yggLIc claspui-toolbar-section';

      container.appendChild(createGasStyleButton('claspui-btn-download', ICONS.download, 'Download', 'Download project files', () => openModal('download')));
      container.appendChild(createGasStyleButton('claspui-btn-upload', ICONS.upload, 'Upload', 'Upload code files', () => openModal('upload')));
      container.appendChild(createGasSeparator());
      container.appendChild(createGasStyleButton('claspui-btn-format', ICONS.format, 'Format', 'Format code', () => openModal('format')));
      container.appendChild(createGasSeparator());
      container.appendChild(createGasStyleButton('claspui-btn-push', ICONS.githubPush, 'Push', 'Push to GitHub', () => openModal('push')));
      container.appendChild(createGasStyleButton('claspui-btn-pull', ICONS.githubPull, 'Pull', 'Pull from GitHub', () => openModal('pull')));

      toolbarSection.insertBefore(container, instk);
      console.log('[ClaspUI] Buttons injected for:', SCRIPT_ID);
      return true;
    }

    // ------------------------------------------------------------------
    // MUTATION OBSERVER — wait for toolbar DOM
    // ------------------------------------------------------------------

    const observer = new MutationObserver(() => {
      if (!document.getElementById('claspui-ext-root')) injectButtons();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    injectButtons();

    // ------------------------------------------------------------------
    // MONACO ACCESS via background script
    // ------------------------------------------------------------------
    // CSP on script.google.com blocks inline <script> injection.
    // Instead, we ask the background service worker to run
    // chrome.scripting.executeScript with world:'MAIN' to access Monaco.

    function getEditorContent() {
      return sendMsg('monaco:read');
    }

    function setEditorContent(text, { uri, version }) {
      return sendMsg('monaco:write', { text, uri, version });
    }

    async function formatCurrentFile() {
      // Determine current file type from active tab
      const activeTab = document.querySelector('.cC1eCc.BxKj0b');
      const tabLabel = activeTab?.textContent?.trim() || '';
      let ext = '.gs';
      if (tabLabel.endsWith('.html')) ext = '.html';
      else if (tabLabel.endsWith('.json') || tabLabel === 'appsscript') ext = '.json';

      showToast('Formatting...', 'pending');

      const editorData = await getEditorContent();
      if (editorData.error) { showToast(`Error: ${editorData.error}`, 'error'); return; }

      const source = editorData.source;
      if (!source || !source.trim()) { showToast('File is empty', 'error'); return; }

      try {
        const formatted = await formatWithPrettier(source, ext, {
          tabWidth: 2, printWidth: 80, semi: true, singleQuote: false
        });

        if (formatted && formatted !== source) {
          const result = await setEditorContent(formatted, editorData);
          if (result.error) { showToast(`Write error: ${result.error}`, 'error'); }
          else { showToast('Formatted ✓', 'success'); }
        } else {
          showToast('Already formatted ✓', 'success');
        }
      } catch (err) {
        showToast(`Format error: ${err.message}`, 'error');
      }
    }

    // ------------------------------------------------------------------
    // KEYBOARD SHORTCUT: Shift+Alt+F
    // ------------------------------------------------------------------

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && document.getElementById('claspui-modal-backdrop')) {
        e.preventDefault();
        e.stopPropagation();
        closeModal();
        return;
      }
      if (e.shiftKey && e.altKey && e.key === 'F') {
        e.preventDefault();
        e.stopPropagation();
        formatCurrentFile();
      }
    }, { capture: true, signal: listeners.signal });

    // ------------------------------------------------------------------
    // CONTEXT MENU listener — background sends message when clicked
    // ------------------------------------------------------------------

    function onContextMenu(message) {
      if (message.action === 'contextMenu:formatFile') formatCurrentFile();
    }

    extension.runtime.onMessage.addListener(onContextMenu);

    function showToast(message, type) {
      let toast = document.getElementById('claspui-toast');
      if (!toast) {
        toast = document.createElement('div');
        toast.id = 'claspui-toast';
        document.body.appendChild(toast);
      }
      const colors = {
        success: { bg: 'rgba(63, 185, 80, 0.95)', color: '#fff' },
        error: { bg: 'rgba(248, 81, 73, 0.95)', color: '#fff' },
        pending: { bg: 'rgba(210, 153, 34, 0.95)', color: '#fff' }
      };
      const s = colors[type] || colors.pending;
      toast.textContent = message;
      Object.assign(toast.style, {
        position: 'fixed', bottom: '20px', right: '20px',
        padding: '10px 18px', borderRadius: '8px',
        fontSize: '13px', fontFamily: "'Google Sans', -apple-system, sans-serif",
        fontWeight: '500', zIndex: '999999',
        background: s.bg, color: s.color,
        boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
        transition: 'opacity 0.3s ease', opacity: '1'
      });
      if (type !== 'pending') {
        setTimeout(() => {
          toast.style.opacity = '0';
          setTimeout(() => toast.remove(), 300);
        }, 3000);
      }
    }

  // ========================================================================
  // MODAL SYSTEM
  // ========================================================================

  function openModal(mode) {
    closeModal();
    const backdrop = document.createElement('div');
    backdrop.id = 'claspui-modal-backdrop';
    backdrop.className = 'claspui-modal-backdrop';
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });

    const modal = document.createElement('div');
    modal.id = 'claspui-modal';
    modal.className = 'claspui-modal';

    if (mode === 'download') {
      modal.innerHTML = buildDownloadModalHTML(); backdrop.appendChild(modal); document.body.appendChild(backdrop); wireDownloadEvents();
    } else if (mode === 'upload') {
      modal.innerHTML = buildUploadModalHTML(); backdrop.appendChild(modal); document.body.appendChild(backdrop); wireUploadEvents();
    } else if (mode === 'format') {
      modal.innerHTML = buildFormatModalHTML(); backdrop.appendChild(modal); document.body.appendChild(backdrop); wireFormatEvents();
    } else {
      modal.innerHTML = buildGithubModalHTML(mode); backdrop.appendChild(modal); document.body.appendChild(backdrop);
      wireGithubModalEvents(mode);
      validateAndLoadRepos();
    }
    const title = modal.querySelector('.claspui-modal-title');
    title.id = 'claspui-modal-title';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', title.id);
    const logo = document.createElement('img');
    logo.className = 'claspui-brand-mark';
    logo.src = extension.runtime.getURL('icons/logo-white.svg');
    logo.alt = '';
    title.prepend(logo);
    modal.querySelectorAll('.claspui-status-area, .claspui-result, #claspui-auth-status').forEach(el => el.setAttribute('role', 'status'));
    const opener = document.activeElement;
    backdrop.restoreFocus = () => opener?.focus();
    const close = modal.querySelector('#claspui-close-btn');
    close?.setAttribute('aria-label', 'Close ClaspUI dialog');
    close?.focus();
  }

  function closeModal() {
    const existing = document.getElementById('claspui-modal-backdrop');
    if (existing) {
      existing.remove();
      existing.restoreFocus?.();
    }
  }

  // ========================================================================
  // FORMAT MODAL
  // ========================================================================

  function buildFormatModalHTML() {
    return `
      <div class="claspui-modal-header">
        <span class="claspui-modal-title">${ICONS.format} Format Code</span>
        <button id="claspui-close-btn" class="claspui-modal-close">&times;</button>
      </div>
      <div class="claspui-modal-body">
        <div class="claspui-modal-section">
          <label class="claspui-label">Script ID</label>
          <div class="claspui-script-id claspui-mono">${SCRIPT_ID}</div>
        </div>

        <div class="claspui-modal-section">
          <label class="claspui-label">Format Options</label>
          <div class="claspui-checkbox-group">
            <label class="claspui-checkbox-label">
              <input type="checkbox" id="claspui-fmt-gs" checked /> .gs / .js files (JavaScript)
            </label>
            <label class="claspui-checkbox-label">
              <input type="checkbox" id="claspui-fmt-html" checked /> .html files (HTML + embedded CSS/JS)
            </label>
            <label class="claspui-checkbox-label">
              <input type="checkbox" id="claspui-fmt-json" checked /> appsscript.json (JSON manifest)
            </label>
          </div>
        </div>

        <div class="claspui-modal-section">
          <label class="claspui-label">Prettier Settings</label>
          <div class="claspui-row" style="gap:12px;flex-wrap:wrap">
            <div style="flex:1;min-width:120px">
              <label class="claspui-label" style="font-size:11px;color:#8b949e">Tab Width</label>
              <select id="claspui-fmt-tabwidth" class="claspui-select">
                <option value="2" selected>2 spaces</option>
                <option value="4">4 spaces</option>
              </select>
            </div>
            <div style="flex:1;min-width:120px">
              <label class="claspui-label" style="font-size:11px;color:#8b949e">Print Width</label>
              <select id="claspui-fmt-printwidth" class="claspui-select">
                <option value="80" selected>80</option>
                <option value="100">100</option>
                <option value="120">120</option>
              </select>
            </div>
            <div style="flex:1;min-width:120px">
              <label class="claspui-label" style="font-size:11px;color:#8b949e">Semicolons</label>
              <select id="claspui-fmt-semi" class="claspui-select">
                <option value="true" selected>Yes</option>
                <option value="false">No</option>
              </select>
            </div>
            <div style="flex:1;min-width:120px">
              <label class="claspui-label" style="font-size:11px;color:#8b949e">Quotes</label>
              <select id="claspui-fmt-quotes" class="claspui-select">
                <option value="false" selected>Double</option>
                <option value="true">Single</option>
              </select>
            </div>
          </div>
        </div>

        <div id="claspui-fmt-status" class="claspui-status-area"></div>
        <div id="claspui-fmt-result" class="claspui-result" style="display:none"></div>
      </div>
      <div class="claspui-modal-footer">
        <button id="claspui-cancel-btn" class="claspui-btn-sm claspui-btn-secondary">Cancel</button>
        <button id="claspui-format-btn" class="claspui-btn-sm claspui-btn-primary">
          ${ICONS.format} Format & Push
        </button>
      </div>
    `;
  }

  function wireFormatEvents() {
    document.getElementById('claspui-close-btn').addEventListener('click', closeModal);
    document.getElementById('claspui-cancel-btn').addEventListener('click', closeModal);

    document.getElementById('claspui-format-btn').addEventListener('click', async () => {
      const btn = document.getElementById('claspui-format-btn');
      const statusEl = document.getElementById('claspui-fmt-status');

      const formatGs = document.getElementById('claspui-fmt-gs').checked;
      const formatHtml = document.getElementById('claspui-fmt-html').checked;
      const formatJson = document.getElementById('claspui-fmt-json').checked;

      if (!formatGs && !formatHtml && !formatJson) {
        showResult('claspui-fmt-result', 'Select at least one file type to format', 'error');
        return;
      }

      const tabWidth = parseInt(document.getElementById('claspui-fmt-tabwidth').value);
      const printWidth = parseInt(document.getElementById('claspui-fmt-printwidth').value);
      const semi = document.getElementById('claspui-fmt-semi').value === 'true';
      const singleQuote = document.getElementById('claspui-fmt-quotes').value === 'true';

      btn.disabled = true;
      btn.innerHTML = '<span class="claspui-spinner"></span> Formatting...';
      statusEl.innerHTML = '<div class="claspui-status-step claspui-status-running">Fetching project files...</div>';

      try {
        // 1. Fetch current project content
        await requireGoogle(btn, statusEl);
        statusEl.textContent = 'Fetching project files...';
        const result = await sendMsg('gas:download');
        if (!btn.isConnected) return;
        if (!result.success) throw new Error(result.error);

        const files = result.files;
        statusEl.innerHTML = `<div class="claspui-status-step claspui-status-complete">Fetched ${files.length} files</div>`;
        statusEl.innerHTML += '<div class="claspui-status-step claspui-status-running">Formatting...</div>';

        // 2. Format each file
        let formattedCount = 0;
        let errorCount = 0;
        const formattedFiles = [];

        for (const file of files) {
          const shouldFormat =
            (formatGs && (file.ext === '.gs' || file.ext === '.js')) ||
            (formatHtml && file.ext === '.html') ||
            (formatJson && file.ext === '.json');

          if (!shouldFormat) {
            formattedFiles.push({ name: file.name, type: file.type, source: file.source });
            continue;
          }

          try {
            const formatted = await formatWithPrettier(file.source, file.ext, { tabWidth, printWidth, semi, singleQuote });
            formattedFiles.push({ name: file.name, type: file.type, source: formatted });
            formattedCount++;
          } catch (fmtErr) {
            console.warn(`[ClaspUI Format] Error formatting ${file.fullName}:`, fmtErr.message);
            formattedFiles.push({ name: file.name, type: file.type, source: file.source });
            errorCount++;
          }
        }

        statusEl.innerHTML = `
          <div class="claspui-status-step claspui-status-complete">Fetched ${files.length} files</div>
          <div class="claspui-status-step claspui-status-complete">Formatted ${formattedCount} files${errorCount > 0 ? ` (${errorCount} skipped)` : ''}</div>
          <div class="claspui-status-step claspui-status-running">Pushing formatted code...</div>
        `;

        if (!btn.isConnected) return;
        if (!formattedFiles.some((file, index) => file.source !== files[index].source)) {
          showResult('claspui-fmt-result', 'No files changed.' + (errorCount ? ' Some files could not be formatted.' : ''), errorCount ? 'error' : 'success');
          statusEl.textContent = '';
          btn.disabled = false;
          btn.textContent = 'Format & Push';
          return;
        }
        // 3. Push formatted files back
        const pushResult = await sendMsg('gas:upload', { files: formattedFiles, preserveManifest: false });
        if (!pushResult.success) throw new Error(pushResult.error);

        statusEl.innerHTML = `
          <div class="claspui-status-step claspui-status-complete">Fetched ${files.length} files</div>
          <div class="claspui-status-step claspui-status-complete">Formatted ${formattedCount} files${errorCount > 0 ? ` (${errorCount} skipped)` : ''}</div>
          <div class="claspui-status-step claspui-status-complete">Pushed to project</div>
        `;

        showResult('claspui-fmt-result', `Formatted ${formattedCount} files. Refresh editor to see changes.`, 'success');

        if (!btn.isConnected) return;
        const footer = btn.closest('.claspui-modal-footer');
        footer.innerHTML = `<button id="claspui-done-btn" class="claspui-btn-sm claspui-btn-success">✓ Done — Refresh Editor</button>`;
        document.getElementById('claspui-done-btn').focus();
        document.getElementById('claspui-done-btn').addEventListener('click', () => { closeModal(); window.location.reload(); });

      } catch (err) {
        if (!statusEl.isConnected) return;
        statusEl.textContent = 'Formatting failed';
        showResult('claspui-fmt-result', `Error: ${err.message}`, 'error');
        btn.disabled = false;
        btn.innerHTML = `${ICONS.format} Retry Format`;
      }
    });
  }

  // ========================================================================
  // PRETTIER FORMATTING ENGINE
  // ========================================================================

  /**
   * Format code using Prettier standalone (loaded via manifest content_scripts).
   * Supports: JS/GS (babel), HTML (html — which handles embedded CSS and JS),
   *           JSON (json), and CSS (css via postcss plugin).
   *
   * The bundled plugins provide matching parsers and printers.
   */
  async function formatWithPrettier(source, ext, options) {
    // Determine parser based on file extension
    let parser;
    if (ext === '.gs' || ext === '.js') parser = 'babel';
    else if (ext === '.html') parser = 'html';
    else if (ext === '.json') parser = 'json';
    else if (ext === '.css') parser = 'css';
    else return source; // Unknown type, return as-is

    // Collect available plugins from the global prettierPlugins object
    // These are loaded via the manifest content_scripts entries
    const plugins = [];
    if (typeof prettierPlugins !== 'undefined') {
      if (prettierPlugins.babel) plugins.push(prettierPlugins.babel);
      if (prettierPlugins.html) plugins.push(prettierPlugins.html);
      if (prettierPlugins.postcss) plugins.push(prettierPlugins.postcss);
      if (prettierPlugins.estree) plugins.push(prettierPlugins.estree);
    }

    if (typeof prettier === 'undefined' || !prettier.format) {
      throw new Error('Prettier not loaded. Check extension configuration.');
    }

    const formatted = await prettier.format(source, {
      parser,
      plugins,
      tabWidth: options.tabWidth || 2,
      printWidth: options.printWidth || 80,
      semi: options.semi !== false,
      singleQuote: options.singleQuote || false,
      trailingComma: 'es5',
      bracketSpacing: true,
      htmlWhitespaceSensitivity: 'css',
      embeddedLanguageFormatting: 'auto' // This ensures CSS inside HTML gets formatted
    });

    return formatted;
  }

  // ========================================================================
  // DOWNLOAD MODAL
  // ========================================================================

  function buildDownloadModalHTML() {
    return `
      <div class="claspui-modal-header">
        <span class="claspui-modal-title">${ICONS.download} Download Project</span>
        <button id="claspui-close-btn" class="claspui-modal-close">&times;</button>
      </div>
      <div class="claspui-modal-body">
        <div class="claspui-modal-section">
          <label class="claspui-label">Script ID</label>
          <div class="claspui-script-id claspui-mono">${SCRIPT_ID}</div>
        </div>
        <div class="claspui-modal-section">
          <label class="claspui-label">Download Options</label>
          <div class="claspui-checkbox-group">
            <label class="claspui-checkbox-label"><input type="checkbox" id="claspui-dl-merged" checked /> Include merged Markdown file</label>
            <label class="claspui-checkbox-label"><input type="checkbox" id="claspui-dl-individual" /> Include individual code files</label>
          </div>
        </div>
        <div id="claspui-dl-status" class="claspui-status-area"></div>
        <div id="claspui-dl-result" class="claspui-result" style="display:none"></div>
      </div>
      <div class="claspui-modal-footer">
        <button id="claspui-cancel-btn" class="claspui-btn-sm claspui-btn-secondary">Cancel</button>
        <button id="claspui-download-btn" class="claspui-btn-sm claspui-btn-primary">${ICONS.download} Download</button>
      </div>
    `;
  }

  function wireDownloadEvents() {
    document.getElementById('claspui-close-btn').addEventListener('click', closeModal);
    document.getElementById('claspui-cancel-btn').addEventListener('click', closeModal);

    document.getElementById('claspui-download-btn').addEventListener('click', async () => {
      const btn = document.getElementById('claspui-download-btn');
      const statusEl = document.getElementById('claspui-dl-status');
      const includeMerged = document.getElementById('claspui-dl-merged').checked;
      const includeIndividual = document.getElementById('claspui-dl-individual').checked;

      if (!includeMerged && !includeIndividual) {
        showResult('claspui-dl-result', 'Please select at least one download option', 'error');
        return;
      }

      btn.disabled = true;
      btn.innerHTML = '<span class="claspui-spinner"></span> Downloading...';
      statusEl.innerHTML = '<div class="claspui-status-step claspui-status-running">Fetching project files...</div>';

      try {
        await requireGoogle(btn, statusEl);
        statusEl.textContent = 'Fetching project files...';
        const result = await sendMsg('gas:download');
        if (!btn.isConnected) return;
        if (!result.success) throw new Error(result.error);

        statusEl.innerHTML = '<div class="claspui-status-step claspui-status-complete">Project files fetched</div>';
        const folderName = sanitizeFolderName(result.projectName);

        if (includeMerged && !includeIndividual) {
          // Single merged file — plain .md download
          const mdBlob = new Blob([result.mergedMarkdown], { type: 'text/markdown;charset=utf-8' });
          downloadBlob(mdBlob, result.mergedFileName);
          statusEl.innerHTML = `
            <div class="claspui-status-step claspui-status-complete">Project files fetched (${result.totalFilesCount} files)</div>
            <div class="claspui-status-step claspui-status-complete">Markdown file downloading</div>
          `;
          showResult('claspui-dl-result', 'Success! Merged Markdown file ready.', 'success');
        } else {
          const zipFiles = [];
          if (includeMerged && result.mergedMarkdown) {
            zipFiles.push({ name: result.mergedFileName, content: result.mergedMarkdown });
          }
          if (includeIndividual && result.files) {
            for (const file of result.files) zipFiles.push({ name: file.fullName, content: file.source });
          }
          statusEl.innerHTML += '<div class="claspui-status-step claspui-status-running">Creating ZIP...</div>';
          const zipBlob = createZipBlob(zipFiles);
          downloadBlob(zipBlob, `${folderName}.zip`);
          statusEl.innerHTML = `
            <div class="claspui-status-step claspui-status-complete">Project files fetched (${result.totalFilesCount} files)</div>
            <div class="claspui-status-step claspui-status-complete">ZIP created and downloading</div>
          `;
          showResult('claspui-dl-result', `Success! Downloaded ${zipFiles.length} file${zipFiles.length !== 1 ? 's' : ''} as ZIP.`, 'success');
        }

        if (!btn.isConnected) return;
        const footer = btn.closest('.claspui-modal-footer');
        footer.innerHTML = `
          <button id="claspui-done-btn" class="claspui-btn-sm claspui-btn-success">✓ Done — Close</button>
        `;
        document.getElementById('claspui-done-btn').focus();
        document.getElementById('claspui-done-btn').addEventListener('click', closeModal);

      } catch (err) {
        if (!statusEl.isConnected) return;
        statusEl.innerHTML = '<div class="claspui-status-step claspui-status-error">Download failed</div>';
        showResult('claspui-dl-result', `Error: ${err.message}`, 'error');
        btn.disabled = false;
        btn.innerHTML = `${ICONS.download} Retry Download`;
      }
    });
  }

  // ========================================================================
  // UPLOAD MODAL
  // ========================================================================

  function buildUploadModalHTML() {
    return `
      <div class="claspui-modal-header">
        <span class="claspui-modal-title">${ICONS.upload} Upload to Project</span>
        <button id="claspui-close-btn" class="claspui-modal-close">&times;</button>
      </div>
      <div class="claspui-modal-body">
        <div class="claspui-modal-section">
          <label class="claspui-label">Script ID</label>
          <div class="claspui-script-id claspui-mono">${SCRIPT_ID}</div>
        </div>
        <div class="claspui-modal-section">
          <label class="claspui-label">Select Files to Upload</label>
          <div id="claspui-upload-zone" class="claspui-upload-zone">
            <div class="claspui-upload-icon">${ICONS.upload}</div>
            <div>Click to select or drag & drop files</div>
            <div class="claspui-hint">.gs, .js, .html, .json files supported</div>
          </div>
          <input type="file" id="claspui-file-input" multiple accept=".gs,.js,.html,.json" style="display:none" />
          <div id="claspui-staged-files" class="claspui-staged-list"></div>
        </div>
        <div class="claspui-modal-section">
          <label class="claspui-checkbox-label">
            <input type="checkbox" id="claspui-preserve-manifest" checked /> Preserve existing appsscript.json manifest
          </label>
        </div>
        <div class="claspui-warning-box" style="display:none" id="claspui-upload-warning">
          <strong>⚠️ Warning:</strong> This will replace ALL files in the project.
        </div>
        <div id="claspui-upload-status" class="claspui-status-area"></div>
        <div id="claspui-upload-result" class="claspui-result" style="display:none"></div>
      </div>
      <div class="claspui-modal-footer">
        <button id="claspui-cancel-btn" class="claspui-btn-sm claspui-btn-secondary">Cancel</button>
        <button id="claspui-upload-btn" class="claspui-btn-sm claspui-btn-upload" disabled>${ICONS.upload} Upload</button>
      </div>
    `;
  }

  function wireUploadEvents() {
    let uploadedFiles = [];
    const fileInput = document.getElementById('claspui-file-input');
    const uploadZone = document.getElementById('claspui-upload-zone');
    const uploadBtn = document.getElementById('claspui-upload-btn');
    const warningBox = document.getElementById('claspui-upload-warning');

    document.getElementById('claspui-close-btn').addEventListener('click', closeModal);
    document.getElementById('claspui-cancel-btn').addEventListener('click', closeModal);

    uploadZone.addEventListener('click', () => fileInput.click());
    uploadZone.addEventListener('dragover', (e) => { e.preventDefault(); uploadZone.classList.add('claspui-upload-zone-active'); });
    uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('claspui-upload-zone-active'));
    uploadZone.addEventListener('drop', (e) => { e.preventDefault(); uploadZone.classList.remove('claspui-upload-zone-active'); handleFiles(e.dataTransfer.files); });
    fileInput.addEventListener('change', (e) => handleFiles(e.target.files));

    function handleFiles(fileList) {
      for (const file of fileList) {
        const ext = '.' + file.name.split('.').pop().toLowerCase();
        if (!['.gs', '.js', '.html', '.json'].includes(ext)) continue;
        if (uploadedFiles.find(f => f.fileName === file.name)) continue;
        const reader = new FileReader();
        reader.onload = (e) => {
          const baseName = file.name.replace(/\.[^.]+$/, '');
          let type = 'SERVER_JS';
          if (ext === '.html') type = 'HTML';
          else if (ext === '.json') type = 'JSON';
          if (!fileInput.isConnected || uploadedFiles.some(f => f.name === baseName)) return;
          uploadedFiles.push({ fileName: file.name, name: baseName, type, source: e.target.result, size: file.size });
          renderStagedFiles();
        };
        reader.onerror = () => { if (fileInput.isConnected) showResult('claspui-upload-result', 'Could not read ' + file.name, 'error'); };
        reader.readAsText(file);
      }
    }

    function renderStagedFiles() {
      const container = document.getElementById('claspui-staged-files');
      container.innerHTML = '';
      for (const file of uploadedFiles) {
        const item = document.createElement('div'); item.className = 'claspui-staged-item';
        const ext = file.fileName.split('.').pop().toLowerCase();
        item.innerHTML = `<span class="claspui-file-ext">${ext}</span><span class="claspui-staged-name"></span><span class="claspui-file-size">${formatBytes(file.size)}</span><button class="claspui-staged-remove">&times;</button>`;
        item.querySelector('.claspui-staged-name').textContent = file.fileName;
        item.querySelector('button').dataset.file = file.fileName;
        container.appendChild(item);
      }
      container.querySelectorAll('.claspui-staged-remove').forEach(btn => {
        btn.addEventListener('click', (e) => { uploadedFiles = uploadedFiles.filter(f => f.fileName !== e.target.getAttribute('data-file')); renderStagedFiles(); });
      });
      uploadBtn.disabled = uploadedFiles.length === 0;
      warningBox.style.display = uploadedFiles.length > 0 ? '' : 'none';
    }

    uploadBtn.addEventListener('click', async () => {
      if (uploadedFiles.length === 0) return;
      const statusEl = document.getElementById('claspui-upload-status');
      const preserveManifest = document.getElementById('claspui-preserve-manifest').checked;
      uploadBtn.disabled = true;
      uploadBtn.innerHTML = '<span class="claspui-spinner"></span> Uploading...';
      statusEl.innerHTML = '<div class="claspui-status-step claspui-status-running">Uploading files...</div>';
      try {
        const filesToUpload = uploadedFiles.map(f => ({ name: f.name, type: f.type, source: f.source }));
        await requireGoogle(uploadBtn, statusEl);
        statusEl.textContent = 'Uploading files...';
        const result = await sendMsg('gas:upload', { files: filesToUpload, preserveManifest });
        if (!statusEl.isConnected) return;
        if (!result.success) throw new Error(result.error);
        statusEl.innerHTML = `<div class="claspui-status-step claspui-status-complete">Uploaded ${result.filesUploaded} files</div>`;
        showResult('claspui-upload-result', `Success! Uploaded ${result.filesUploaded} files. Refresh editor to see changes.`, 'success');
        if (!uploadBtn.isConnected) return;
        const footer = uploadBtn.closest('.claspui-modal-footer');
        footer.innerHTML = `<button id="claspui-done-btn" class="claspui-btn-sm claspui-btn-success">✓ Done — Refresh Editor</button>`;
        document.getElementById('claspui-done-btn').focus();
        document.getElementById('claspui-done-btn').addEventListener('click', () => { closeModal(); window.location.reload(); });
      } catch (err) {
        if (!statusEl.isConnected) return;
        statusEl.innerHTML = '<div class="claspui-status-step claspui-status-error">Upload failed</div>';
        showResult('claspui-upload-result', `Error: ${err.message}`, 'error');
        uploadBtn.disabled = false;
        uploadBtn.innerHTML = `${ICONS.upload} Retry Upload`;
      }
    });
  }

  // ========================================================================
  // GITHUB MODAL
  // ========================================================================

  function buildGithubModalHTML(mode) {
    const isPush = mode === 'push';
    const icon = isPush ? ICONS.githubPush : ICONS.githubPull;
    const title = isPush ? 'Push to GitHub' : 'Pull from GitHub';
    const actionLabel = isPush ? 'Push' : 'Pull';
    const actionColor = isPush ? '#238636' : '#4493f8';

    return `
      <div class="claspui-modal-header">
        <span class="claspui-modal-title">${icon} ${title}</span>
        <button id="claspui-close-btn" class="claspui-modal-close">&times;</button>
      </div>
      <div class="claspui-modal-body">
        <div class="claspui-modal-section">
          <label class="claspui-label">Script ID</label>
          <div class="claspui-script-id claspui-mono">${SCRIPT_ID}</div>
        </div>
        <div class="claspui-modal-section">
          <div class="claspui-row">
            <button id="claspui-github-settings" class="claspui-btn-sm claspui-btn-secondary">GitHub settings</button>
            <button id="claspui-reconnect-btn" class="claspui-btn-sm claspui-btn-secondary">Refresh connection</button>
          </div>
          <div id="claspui-auth-status" class="claspui-hint"></div>
        </div>
        <div id="claspui-sync-section" class="claspui-modal-section" style="display:none">
          <label class="claspui-label">Repository</label>
          <select id="claspui-repo-select" class="claspui-select"><option value="">Select repository...</option></select>
          <label class="claspui-label" style="margin-top:12px">Branch</label>
          <select id="claspui-branch-select" class="claspui-select"><option value="">Select branch...</option></select>
          ${isPush ? `<label class="claspui-label" style="margin-top:12px">Commit Message</label><input type="text" id="claspui-commit-msg" class="claspui-input" placeholder="ClaspUI sync" />` : ''}
        </div>
        <div id="claspui-result" class="claspui-result" style="display:none"></div>
      </div>
      <div class="claspui-modal-footer">
        <button id="claspui-cancel-btn" class="claspui-btn-sm claspui-btn-secondary">Cancel</button>
        <button id="claspui-action-btn" class="claspui-btn-sm" style="background:${actionColor};color:#fff" disabled>${icon} ${actionLabel}</button>
      </div>
    `;
  }

  function wireGithubModalEvents(mode) {
    document.getElementById('claspui-close-btn').addEventListener('click', closeModal);
    document.getElementById('claspui-cancel-btn').addEventListener('click', closeModal);
    document.getElementById('claspui-github-settings').addEventListener('click', () => sendMsg('github:openSettings'));
    document.getElementById('claspui-reconnect-btn').addEventListener('click', validateAndLoadRepos);

    document.getElementById('claspui-repo-select').addEventListener('change', async event => {
      const repoSelect = event.target;
      const branchSelect = document.getElementById('claspui-branch-select');
      const repo = state.repos.find(entry => entry.fullName === repoSelect.value);
      state.selectedRepo = repo;
      state.selectedBranch = null;
      branchSelect.replaceChildren(new Option('Select branch...', ''));
      updateActionBtn();
      if (!repo) return;

      const result = await sendMsg('github:listBranches', { owner: repo.owner, repo: repo.name });
      if (!repoSelect.isConnected || state.selectedRepo !== repo) return;
      if (!result.success) {
        showResult('claspui-result', result.error, 'error');
        return;
      }
      for (const branch of result.branches) branchSelect.add(new Option(branch.name, branch.name));
      branchSelect.value = repo.defaultBranch;
      state.selectedBranch = branchSelect.value || null;
      updateActionBtn();
    });

    document.getElementById('claspui-branch-select').addEventListener('change', (e) => { state.selectedBranch = e.target.value || null; updateActionBtn(); });

    document.getElementById('claspui-action-btn').addEventListener('click', async () => {
      const btn = document.getElementById('claspui-action-btn');
      const repo = state.selectedRepo;
      const branch = state.selectedBranch;
      if (!repo || !branch) return;
      const confirmed = mode === 'push'
        ? confirm('Send this Apps Script project to GitHub at ' + repo.fullName + ' (' + branch + ')? Repository visibility determines who can read the code.')
        : confirm('Replace the saved files in this Apps Script project with files from ' + repo.fullName + ' (' + branch + ')?');
      if (!confirmed) return;
      const status = document.getElementById('claspui-result');
      status.style.display = '';
      btn.disabled = true;
      btn.textContent = mode === 'push' ? 'Pushing...' : 'Pulling...';
      try {
        await requireGoogle(btn, status);
        status.textContent = mode === 'push' ? 'Pushing to GitHub...' : 'Pulling into Apps Script...';
        let result;
        if (mode === 'push') {
          const commitMsg = document.getElementById('claspui-commit-msg')?.value || undefined;
          result = await sendMsg('github:push', { owner: repo.owner, repo: repo.name, branch, commitMessage: commitMsg });
        } else {
          result = await sendMsg('github:pull', { owner: repo.owner, repo: repo.name, branch });
        }
        if (!btn.isConnected) return;
        if (result.success) {
          const count = result.filesPushed || result.filesUpdated || 0;
          showResult('claspui-result', mode === 'pull' ? `Success! ${count} files pulled. Refresh editor.` : `Success! ${count} files pushed.`, 'success');
          if (!btn.isConnected) return;
        const footer = btn.closest('.claspui-modal-footer');
          footer.innerHTML = `<button id="claspui-success-close" class="claspui-btn-sm claspui-btn-success">✓ Done — Close</button>`;
          document.getElementById('claspui-success-close').focus();
          document.getElementById('claspui-success-close').addEventListener('click', closeModal);
        } else { showResult('claspui-result', `Error: ${result.error}`, 'error'); btn.disabled = false; btn.textContent = mode === 'push' ? 'Push' : 'Pull'; }
      } catch (err) { showResult('claspui-result', `Error: ${err.message}`, 'error'); btn.disabled = false; btn.textContent = mode === 'push' ? 'Push' : 'Pull'; }
    });
  }

  // ========================================================================
  // SHARED HELPERS
  // ========================================================================

  async function validateAndLoadRepos() {
    const select = document.getElementById('claspui-repo-select');
    const refresh = document.getElementById('claspui-reconnect-btn');
    const sync = document.getElementById('claspui-sync-section');
    if (!select || refresh.disabled) return;
    refresh.disabled = true;
    state.selectedRepo = null;
    state.selectedBranch = null;
    sync.style.display = 'none';
    select.replaceChildren(new Option('Select repository...', ''));
    updateActionBtn();
    showStatus('claspui-auth-status', 'Checking GitHub connection...', 'pending');
    try {
      const connection = await sendMsg('github:connection');
      if (!select.isConnected) return;
      if (!connection.success) throw new Error(connection.error);
      if (!connection.connected) {
        showStatus('claspui-auth-status', 'Connect a GitHub token in GitHub settings, then refresh here.', 'pending');
        return;
      }
      const result = await sendMsg('github:listRepos');
      if (!select.isConnected) return;
      if (!result.success) throw new Error(result.error);
      state.repos = result.repos;
      for (const repo of result.repos) select.add(new Option(repo.fullName + (repo.private ? ' (private)' : ''), repo.fullName));
      sync.style.display = '';
      showStatus('claspui-auth-status', 'Connected as ' + connection.login, 'success');
    } catch (error) {
      if (select.isConnected) showStatus('claspui-auth-status', error.message, 'error');
    } finally {
      refresh.disabled = false;
    }
  }

  function updateActionBtn() { const btn = document.getElementById('claspui-action-btn'); if (btn) btn.disabled = !(state.selectedRepo && state.selectedBranch); }
  function showStatus(id, msg, type) { const el = document.getElementById(id); if (!el) return; el.textContent = msg; el.className = 'claspui-hint claspui-hint-' + type; }
  function showResult(id, msg, type) { const el = document.getElementById(id); if (!el) return; el.style.display = ''; el.className = `claspui-result claspui-result-${type}`; el.textContent = msg; }
  function sanitizeFolderName(n) { return n.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').trim() || 'Unnamed_Project'; }
  function formatBytes(b) { if (b < 1024) return b + ' B'; if (b < 1048576) return (b / 1024).toFixed(1) + ' KB'; return (b / 1048576).toFixed(1) + ' MB'; }

  // ========================================================================
  // ZIP (inline, no deps)
  // ========================================================================

  function createZipBlob(files) {
    const localFileHeaders = []; const centralDirectory = []; let offset = 0;
    for (const file of files) {
      const utf8Name = new TextEncoder().encode(file.name);
      const utf8Content = new TextEncoder().encode(file.content);
      const crc = crc32(utf8Content);
      const lh = new Uint8Array(30 + utf8Name.length); const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true); lv.setUint16(10, 0, true); lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true); lv.setUint32(18, utf8Content.length, true);
      lv.setUint32(22, utf8Content.length, true); lv.setUint16(26, utf8Name.length, true); lv.setUint16(28, 0, true);
      lh.set(utf8Name, 30); localFileHeaders.push(lh, utf8Content);
      const ce = new Uint8Array(46 + utf8Name.length); const cv = new DataView(ce.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, 0, true); cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, utf8Content.length, true);
      cv.setUint32(24, utf8Content.length, true); cv.setUint16(28, utf8Name.length, true);
      cv.setUint16(30, 0, true); cv.setUint16(32, 0, true); cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, offset, true);
      ce.set(utf8Name, 46); centralDirectory.push(ce);
      offset += 30 + utf8Name.length + utf8Content.length;
    }
    let cs = 0; centralDirectory.forEach(e => cs += e.length);
    const er = new Uint8Array(22); const ev = new DataView(er.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(4, 0, true); ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, cs, true); ev.setUint32(16, offset, true); ev.setUint16(20, 0, true);
    return new Blob([...localFileHeaders, ...centralDirectory, er], { type: 'application/zip' });
  }

  function crc32(data) {
    let crc = 0xFFFFFFFF; const table = [];
    for (let i = 0; i < 256; i++) { let c = i; for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); table[i] = c; }
    for (let i = 0; i < data.length; i++) crc = table[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
  }

    return () => {
      observer.disconnect();
      listeners.abort();
      if (extension.runtime?.id) extension.runtime.onMessage.removeListener(onContextMenu);
    };
  }

})();

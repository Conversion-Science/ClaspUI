/**
 * ClaspUI - GitHub Integration Module (renderer)
 * Manages GitHub sync UI: authentication, repo/branch selection, push/pull
 * This module is loaded after renderer.js and attaches to the existing app state.
 */

// ============================================================================
// STATE
// ============================================================================

const githubState = {
  method: null,
  loadingRepos: false,
  user: null,
  repos: [],
  branches: [],
  selectedRepo: null,
  selectedBranch: null,
  folderPath: null,
  isLoading: false,
  lastResult: null
};

// ============================================================================
// INITIALIZATION
// ============================================================================

function initGithubView() {
  const view = document.getElementById('githubView');
  let wasActive = false;
  new MutationObserver(() => {
    const active = view.classList.contains('active');
    if (active && !wasActive) {
      updateGithubConnection();
      void claspConnections.github.refresh();
    }
    wasActive = active;
  }).observe(view, { attributes:true, attributeFilter:['class'] });
  document.addEventListener('connectionchange', event => { if (event.detail === 'github') updateGithubConnection(); });
  updateGithubConnection();
  window.claspui.onGithubProgress(data => updateGithubSteps(data.steps));
}

// ============================================================================
// AUTHENTICATION
// ============================================================================

function clearGithubSelection() {
  githubState.repos = [];
  githubState.branches = [];
  githubState.selectedRepo = null;
  githubState.selectedBranch = null;
  populateRepoSelect([]);
  populateBranchSelect([]);
  toggleCreateRepoForm(false);
  toggleCreateBranchForm(false);
  clearGithubResult();
}

/** Follows the shared connection in the title bar. */
function updateGithubConnection() {
  const { state: status, method, user } = claspConnections.github;
  if (status !== 'checking') {
    if (githubState.method !== method || githubState.user?.login !== user?.login) clearGithubSelection();
    githubState.method = method;
    githubState.user = user;
  }
  const gate = document.getElementById('githubGate');
  gate.hidden = Boolean(githubState.user);
  updateGithubSyncUI(Boolean(githubState.user));
  if (gate.hidden) {
    if (!githubState.repos.length && document.getElementById('githubView').classList.contains('active')) void githubLoadRepos();
    return;
  }
  const { el, icon, button, progressText } = ClaspUIKit;
  gate.replaceChildren(...status === 'checking' ? [progressText('Checking your GitHub connection')] :
    [icon('github'), el('p', 'Connect GitHub to push and pull your code.'),
      button('Connect GitHub', () => claspConnections.github.open(), { className: 'kit-button-primary' })]);
}

// ============================================================================
// // REPO & BRANCH MANAGEMENT
// ============================================================================

async function githubLoadRepos() {
  if (!githubState.user || githubState.loadingRepos) return;
  const { method } = githubState;
  const status = document.getElementById('githubConnectionStatus');
  githubState.loadingRepos = true;
  ClaspUIKit.notice(status, 'Loading your repositories', { tone: 'busy' });
  try {
    const result = await logGithub('loading repositories', window.claspui.githubListRepos({ method, page: 1, perPage: 100 }));
    if (!result.success) throw new Error(result.error);
    if (method !== githubState.method) return;
    const previousRepo = githubState.selectedRepo?.fullName;
    githubState.repos = result.repos;
    populateRepoSelect(result.repos);
    if (result.repos.some(repo => repo.fullName === previousRepo)) document.getElementById('githubRepoSelect').value = previousRepo;
    ClaspUIKit.notice(status, '');
  } catch (error) {
    ClaspUIKit.notice(status, error.message, { tone: 'error', title: 'Your repositories could not load', action: { label: 'Try again', icon: 'refresh', run: () => void githubLoadRepos() } });
  } finally {
    githubState.loadingRepos = false;
    if (method !== githubState.method) void githubLoadRepos();
  }
}

async function githubOnRepoChange() {
  const repoSelect = document.getElementById('githubRepoSelect');
  const selectedValue = repoSelect.value;
  
  if (selectedValue === '__create__') {
    toggleCreateRepoForm(true);
    return;
  }
  
  toggleCreateRepoForm(false);
  
  if (!selectedValue) {
    githubState.selectedRepo = null;
    githubState.selectedBranch = null;
    githubState.branches = [];
    populateBranchSelect([]);
    return;
  }
  
  const repo = githubState.repos.find(r => r.fullName === selectedValue);
  if (!repo) return;
  
  githubState.selectedRepo = repo;
  githubState.selectedBranch = null;
  populateBranchSelect([]);
  const method = githubState.method;

  // Load branches
  try {
    const result = await logGithub(`loading branches of ${repo.fullName}`, window.claspui.githubListBranches({
      method: githubState.method,
      owner: repo.owner,
      repo: repo.name
    }));
    
    if (method !== githubState.method || githubState.selectedRepo !== repo) return;
    if (!result.success) throw new Error(result.error);
    githubState.branches = result.branches;
    populateBranchSelect(result.branches, repo.defaultBranch);
  } catch (error) {
    showToast({ type: 'error', title: 'Failed to load branches', message: error.message });
  }
}

function githubOnBranchChange() {
  const branchSelect = document.getElementById('githubBranchSelect');
  const selectedValue = branchSelect.value;
  
  if (selectedValue === '__create__') {
    toggleCreateBranchForm(true);
    return;
  }
  
  toggleCreateBranchForm(false);
  githubState.selectedBranch = selectedValue || null;
  updateGithubActions();
}

async function githubCreateNewRepo() {
  const nameInput = document.getElementById('githubNewRepoName');
  const name = nameInput.value.trim();
  
  if (!name) {
    showToast({ type: 'error', title: 'Name Required', message: 'Please enter a repository name' });
    return;
  }

  setGithubLoading(true);
  const control = document.getElementById('githubCreateRepoBtn');
  ClaspUIKit.setBusy(control, 'Creating');
  try {
    const result = await logGithub(`creating repository ${name}`, window.claspui.githubCreateRepo({
      method: githubState.method,
      name,
      isPrivate: true
    }));
    
    if (result.success) {
      showToast({ type: 'success', title: 'Repository Created', message: `${result.repo.fullName} created` });
      nameInput.value = '';
      toggleCreateRepoForm(false);
      await githubLoadRepos();
      
      // Auto-select the new repo
      document.getElementById('githubRepoSelect').value = result.repo.fullName;
      await githubOnRepoChange();
    } else {
      showToast({ type: 'error', title: 'Create Failed', message: result.error });
    }
  } catch (error) {
    showToast({ type: 'error', title: 'Error', message: error.message });
  } finally {
    ClaspUIKit.setBusy(control);
    setGithubLoading(false);
  }
}

async function githubCreateNewBranch() {
  const nameInput = document.getElementById('githubNewBranchName');
  const name = nameInput.value.trim();
  
  if (!name || !githubState.selectedRepo) return;
  
  const fromBranch = githubState.selectedRepo.defaultBranch || 'main';
  
  setGithubLoading(true);
  const control = document.getElementById('githubCreateBranchBtn');
  ClaspUIKit.setBusy(control, 'Creating');
  try {
    const result = await logGithub(`creating branch ${name}`, window.claspui.githubCreateBranch({
      method: githubState.method,
      owner: githubState.selectedRepo.owner,
      repo: githubState.selectedRepo.name,
      newBranch: name,
      fromBranch
    }));
    
    if (result.success) {
      showToast({ type: 'success', title: 'Branch Created', message: `${name} created from ${fromBranch}` });
      nameInput.value = '';
      toggleCreateBranchForm(false);
      
      // Reload branches and select the new one
      const branchResult = await logGithub('loading branches again', window.claspui.githubListBranches({
        method: githubState.method,
        owner: githubState.selectedRepo.owner,
        repo: githubState.selectedRepo.name
      }));
      if (branchResult.success) {
        githubState.branches = branchResult.branches;
        populateBranchSelect(branchResult.branches);
        document.getElementById('githubBranchSelect').value = name;
        githubState.selectedBranch = name;
      }
    } else {
      showToast({ type: 'error', title: 'Create Failed', message: result.error });
    }
  } catch (error) {
    showToast({ type: 'error', title: 'Error', message: error.message });
  } finally {
    ClaspUIKit.setBusy(control);
    setGithubLoading(false);
  }
}

// ============================================================================
// PUSH / PULL
// ============================================================================

async function githubSelectFolder() {
  const result = await window.claspui.selectDirectory();
  if (result.success) {
    githubState.folderPath = result.path;
    document.getElementById('githubFolderPath').value = result.path;
    updateGithubActions();
  }
}

async function githubPush() {
  if (!validateGithubSync()) return;
  
  const commitMessage = document.getElementById('githubCommitMessage').value.trim() || undefined;
  
  setGithubLoading(true);
  const control = document.getElementById('githubPushBtn');
  ClaspUIKit.setBusy(control, 'Pushing to GitHub');
  clearGithubResult();
  
  try {
    const result = await logGithub(`pushing to ${githubState.selectedRepo.fullName}@${githubState.selectedBranch}`, window.claspui.githubPush({
      method: githubState.method,
      owner: githubState.selectedRepo.owner,
      repo: githubState.selectedRepo.name,
      branch: githubState.selectedBranch,
      folderPath: githubState.folderPath,
      commitMessage
    }));
    
    if (result.success) {
      showGithubResult('success', `Pushed ${result.filesPushed} files to ${githubState.selectedRepo.fullName}@${githubState.selectedBranch}`);
      showToast({ type: 'success', title: 'Push Complete', message: `${result.filesPushed} files pushed` });
    } else {
      showGithubResult('error', result.error, 'githubPush');
      showToast({ type: 'error', title: 'Push Failed', message: result.error });
    }
  } catch (error) {
    showGithubResult('error', error.message, 'githubPush');
    showToast({ type: 'error', title: 'Push Error', message: error.message });
  } finally {
    ClaspUIKit.setBusy(control);
    setGithubLoading(false);
  }
}

async function githubPull() {
  if (!validateGithubSync()) return;
  
  setGithubLoading(true);
  const control = document.getElementById('githubPullBtn');
  ClaspUIKit.setBusy(control, 'Pulling from GitHub');
  clearGithubResult();
  
  try {
    const result = await logGithub(`pulling from ${githubState.selectedRepo.fullName}@${githubState.selectedBranch}`, window.claspui.githubPull({
      method: githubState.method,
      owner: githubState.selectedRepo.owner,
      repo: githubState.selectedRepo.name,
      branch: githubState.selectedBranch,
      targetFolder: githubState.folderPath,
      projectName: githubState.selectedRepo.name
    }));
    
    if (result.success) {
      let msg = `Pulled ${result.filesDownloaded} files from ${githubState.selectedRepo.fullName}@${githubState.selectedBranch}`;
      if (result.mergeResult && !result.mergeResult.success) {
        msg += ' (Markdown merge skipped)';
      }
      showGithubResult('success', msg);
      showToast({ type: 'success', title: 'Pull Complete', message: `${result.filesDownloaded} files downloaded` });
    } else {
      showGithubResult('error', result.error, 'githubPull');
      showToast({ type: 'error', title: 'Pull Failed', message: result.error });
    }
  } catch (error) {
    showGithubResult('error', error.message, 'githubPull');
    showToast({ type: 'error', title: 'Pull Error', message: error.message });
  } finally {
    ClaspUIKit.setBusy(control);
    setGithubLoading(false);
  }
}

function validateGithubSync() {
  if (!githubState.user) {
    showToast({ type: 'error', title: 'Not Authenticated', message: 'Please connect your GitHub account first' });
    return false;
  }
  if (!githubState.selectedRepo) {
    showToast({ type: 'error', title: 'No Repository', message: 'Please select a repository' });
    return false;
  }
  if (!githubState.selectedBranch) {
    showToast({ type: 'error', title: 'No Branch', message: 'Please select a branch' });
    return false;
  }
  if (!githubState.folderPath) {
    showToast({ type: 'error', title: 'No Folder', message: 'Please select a local folder' });
    return false;
  }
  return true;
}

// ============================================================================
// UI HELPERS
// ============================================================================

function updateGithubSyncUI(enabled) {
  const syncSection = document.getElementById('githubSyncSection');
  if (enabled) {
    syncSection.classList.remove('hidden');
  } else {
    syncSection.classList.add('hidden');
  }
}

function populateRepoSelect(repos) {
  const select = document.getElementById('githubRepoSelect');
  select.innerHTML = '<option value="">Select repository...</option>';
  
  repos.forEach(repo => {
    const option = document.createElement('option');
    option.value = repo.fullName;
    option.textContent = `${repo.fullName}${repo.private ? ' 🔒' : ''}`;
    select.appendChild(option);
  });
  
  const createOption = document.createElement('option');
  createOption.value = '__create__';
  createOption.textContent = '+ Create new repository';
  select.appendChild(createOption);
}

function populateBranchSelect(branches, defaultBranch) {
  const select = document.getElementById('githubBranchSelect');
  select.innerHTML = '<option value="">Select branch...</option>';
  
  branches.forEach(branch => {
    const option = document.createElement('option');
    option.value = branch.name;
    option.textContent = branch.name + (branch.name === defaultBranch ? ' (default)' : '');
    select.appendChild(option);
  });
  
  const createOption = document.createElement('option');
  createOption.value = '__create__';
  createOption.textContent = '+ Create new branch';
  select.appendChild(createOption);
  
  // Auto-select default branch
  if (branches.some(branch => branch.name === defaultBranch)) {
    select.value = defaultBranch;
    githubState.selectedBranch = defaultBranch;
  }
  updateGithubActions();
}

function toggleCreateRepoForm(show) {
  const form = document.getElementById('githubCreateRepoForm');
  if (show) form.classList.remove('hidden');
  else form.classList.add('hidden');
}

function toggleCreateBranchForm(show) {
  const form = document.getElementById('githubCreateBranchForm');
  if (show) form.classList.remove('hidden');
  else form.classList.add('hidden');
}

function setGithubLoading(loading) {
  githubState.isLoading = loading;
  const buttons = document.querySelectorAll('#githubView .btn');
  buttons.forEach(btn => {
    btn.disabled = loading;
  });
  if (!loading) updateGithubActions();
}

function updateGithubActions() {
  const missing = !githubState.selectedRepo ? 'Choose a repository first.' : !githubState.selectedBranch ? 'Choose a branch.' :
    !githubState.folderPath ? 'Choose a local folder.' : '';
  document.getElementById('githubActionHint').textContent = missing;
  for (const id of ['githubPushBtn', 'githubPullBtn']) document.getElementById(id).disabled = githubState.isLoading || Boolean(missing);
}

function showGithubResult(type, message, retryAction) {
  const container = document.getElementById('githubResultArea');
  
  container.innerHTML = `
    <div class="github-result ${type}">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        ${type === 'success' 
          ? '<path d="M8 16A8 8 0 108 0a8 8 0 000 16zm3.78-9.72a.75.75 0 00-1.06-1.06L7 8.94 5.28 7.22a.75.75 0 00-1.06 1.06l2.25 2.25a.75.75 0 001.06 0l4.25-4.25z" fill="currentColor"/>'
          : '<path d="M8 16A8 8 0 108 0a8 8 0 000 16zM6 5a1 1 0 012 0v3a1 1 0 01-2 0V5zm1 7a1 1 0 100-2 1 1 0 000 2z" fill="currentColor"/>'}
      </svg>
      <span>${escapeHtml(message)}</span>
      ${retryAction ? '<button class="retry-btn" id="githubRetryBtn">Retry</button>' : ''}
    </div>
  `;
  
  // Attach retry handler programmatically
  if (retryAction) {
    const retryBtn = document.getElementById('githubRetryBtn');
    if (retryBtn) {
      const retryFn = retryAction === 'githubPush' ? githubPush : githubPull;
      retryBtn.addEventListener('click', retryFn);
    }
  }
}

function clearGithubResult() {
  document.getElementById('githubResultArea').innerHTML = '';
}

function updateGithubSteps(steps) {
  // Could render step indicators here if a modal is shown
  console.log('[GITHUB STEPS]', steps);
}

// ============================================================================
// EVENT BINDING (CSP-compliant - no inline handlers)
// ============================================================================

document.addEventListener('DOMContentLoaded', () => {
  // Defer init until after main app initializes
  initGithubView();

  // --- Repo & Branch selects ---
  document.getElementById('githubRepoSelect').addEventListener('change', githubOnRepoChange);
  document.getElementById('githubBranchSelect').addEventListener('change', githubOnBranchChange);

  // --- Create Repo form ---
  document.getElementById('githubCreateRepoBtn').addEventListener('click', githubCreateNewRepo);
  document.getElementById('githubCancelCreateRepoBtn').addEventListener('click', () => {
    toggleCreateRepoForm(false);
    document.getElementById('githubRepoSelect').value = '';
  });

  // --- Create Branch form ---
  document.getElementById('githubCreateBranchBtn').addEventListener('click', githubCreateNewBranch);
  document.getElementById('githubCancelCreateBranchBtn').addEventListener('click', () => {
    toggleCreateBranchForm(false);
    document.getElementById('githubBranchSelect').value = '';
  });

  // --- Folder browser ---
  document.getElementById('githubBrowseFolderBtn').addEventListener('click', githubSelectFolder);

  // --- Push / Pull ---
  document.getElementById('githubPushBtn').addEventListener('click', githubPush);
  document.getElementById('githubPullBtn').addEventListener('click', githubPull);
});
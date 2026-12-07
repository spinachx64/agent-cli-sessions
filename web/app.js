const byID = id => document.getElementById(id);

const agentCodex = byID('agent-codex');
const agentAgy = byID('agent-agy');
const agentPi = byID('agent-pi');
const badgeCodex = byID('badge-codex');
const badgeAgy = byID('badge-agy');
const badgePi = byID('badge-pi');
const search = byID('search');
const terminal = byID('terminal');
const itermModeSection = byID('iterm-mode-section');
const itermModeSelect = byID('iterm-mode');
const refresh = byID('refresh');
const settingsBtn = byID('settings-btn');
const settingsDrawer = byID('settings-drawer');
const settingsBackdrop = byID('settings-backdrop');
const settingsClose = byID('settings-close');
const paletteOptions = byID('palette-options');
const themeOptions = byID('theme-options');
const byDirectory = byID('by-directory');
const recent = byID('recent');
const archived = byID('archived');
const countEl = byID('count');
const newDirectory = byID('new-directory');
const status = byID('status');
const installGuide = byID('install-guide');
const installGuideIcon = byID('install-guide-icon');
const installGuideTitle = byID('install-guide-title');
const installGuideDesc = byID('install-guide-desc');
const installGuideCmd = byID('install-guide-cmd');
const installCopyBtn = byID('install-copy-btn');
const installRecheckBtn = byID('install-recheck-btn');
const installDocsLink = byID('install-docs-link');
const actionStatus = byID('action-status');
const directories = byID('directories');
const listSurface = byID('list-surface');
const bulkBar = byID('bulk-bar');
const bulkSelectAll = byID('bulk-select-all');
const bulkSelectLabel = byID('bulk-select-label');
const bulkActions = byID('bulk-actions');
const bulkArchiveBtn = byID('bulk-archive-btn');
const bulkDeleteBtn = byID('bulk-delete-btn');
const bulkClearBtn = byID('bulk-clear-btn');
const list = byID('sessions');
const directoryDialog = byID('directory-dialog');
const directorySessions = byID('directory-sessions');
const directoryActionStatus = byID('directory-action-status');
const directoryTerminal = byID('directory-terminal');
const directoryCopyPath = byID('directory-copy-path');
const directoryLauncherItems = byID('directory-launcher-items');
const agentLaunchers = byID('agent-launchers');
const launchDialog = byID('launch-dialog');
const launchForm = byID('launch-form');
const launchPath = byID('launch-path');
const launchStatus = byID('launch-status');
const launchBrowse = byID('launch-browse');
const launchFavoritesWrap = byID('launch-favorites-wrap');
const launchAgentGrid = byID('launch-agent-grid');
const launchDirectoryTerminal = byID('launch-directory-terminal');
const confirmDialog = byID('confirm-dialog');
const confirmMessage = byID('confirm-message');
const confirmCancel = byID('confirm-cancel');
const confirmOk = byID('confirm-ok');
const toastRegion = byID('toast-region');

const KEYS = {
  terminal: 'codex-session.terminal',
  itermMode: 'codex-session.iterm-mode',
  agent: 'codex-session.agent',
  launchHistory: 'codex-session.launch-history',
  palette: 'codex-session.palette.v2',
  theme: 'codex-session.theme',
};

const agentConfig = {
  codex: { name: 'Codex', supportsArchive: true },
  agy: { name: 'Antigravity', supportsArchive: false },
  pi: { name: 'Pi', supportsArchive: false },
};

let homeDir = '';
let enabledAgents = ['codex', 'agy', 'pi'];
let agentStates = {
  codex: { id: 'codex', name: 'Codex', installed: true, installCommand: 'npm install -g @openai/codex', docsUrl: '' },
  agy: { id: 'agy', name: 'Antigravity', installed: true, installCommand: 'curl -fsSL https://antigravity.google/install.sh | sh', docsUrl: '' },
  pi: { id: 'pi', name: 'Pi', installed: true, installCommand: 'npm install -g @earendil-works/pi-coding-agent', docsUrl: '' },
};
let launchers = [
  { id: 'codex', label: 'Codex', sub: 'codex', brand: 'codex', tag: '' },
  { id: 'agy', label: 'Antigravity', sub: 'agy', brand: 'agy', tag: '' },
  { id: 'pi', label: 'Pi', sub: 'pi', brand: 'pi', tag: '' },
];
let favoriteDirectories = [];

const dates = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const shortTime = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' });
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

let currentAgent = 'codex';
let currentPalette = 'orange';
let currentTheme = 'system';
let launchHistory = [];
let savedTerminal = '';
let savedITermMode = '';
try {
  savedTerminal = localStorage.getItem(KEYS.terminal) || '';
  if (savedTerminal === 'terminal' || savedTerminal === 'iterm2') {
    terminal.value = savedTerminal;
  }
  savedITermMode = localStorage.getItem(KEYS.itermMode) || '';
  if (['window', 'tab', 'by-directory'].includes(savedITermMode)) {
    itermModeSelect.value = savedITermMode;
  }
  const savedAgent = localStorage.getItem(KEYS.agent);
  if (savedAgent && agentConfig[savedAgent]) currentAgent = savedAgent;
  const savedPalette = localStorage.getItem(KEYS.palette);
  if (['orange', 'indigo', 'ocean'].includes(savedPalette)) currentPalette = savedPalette;
  const savedTheme = localStorage.getItem(KEYS.theme);
  if (['system', 'light', 'dark'].includes(savedTheme)) currentTheme = savedTheme;
  const stored = JSON.parse(localStorage.getItem(KEYS.launchHistory));
  if (Array.isArray(stored)) {
    launchHistory = stored.map(entry => typeof entry === 'string' ? entry : entry?.cwd)
      .filter(path => typeof path === 'string' && path).slice(0, 6);
  }
} catch {}

// 按 agent 缓存活跃会话列表，切 tab 秒开；归档仅 codex 按需拉取
const activeCache = { codex: null, agy: null, pi: null };
let archivedSessions = [];
let archivedLoaded = false;

let scope = null;
let view = 'directory';
let loadingCount = 0;
let startingAgent = false;
let browsingDirectory = null;
let submittingLaunch = false;
let pendingDelete = null;
const selectedIds = new Set();
let visibleListSessions = [];

function activeAgent() {
  return agentConfig[currentAgent] || agentConfig.codex;
}

function currentSessions() {
  if (view === 'archived') return archivedSessions;
  return activeCache[currentAgent] || [];
}

function isDarkMode() {
  return currentTheme === 'dark' || (currentTheme === 'system' && darkQuery.matches);
}

function syncCodexLogos() {
  const src = isDarkMode() ? '/brands/codex-dark.png' : '/brands/codex-light.png';
  for (const img of document.querySelectorAll('.codex-logo')) {
    if (img.getAttribute('src') !== src) img.setAttribute('src', src);
  }
}

function applyAppearance() {
  const root = document.documentElement;
  root.dataset.palette = currentPalette;
  root.dataset.resolvedTheme = isDarkMode() ? 'dark' : 'light';
  for (const btn of paletteOptions.querySelectorAll('[data-palette]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.palette === currentPalette));
  }
  for (const btn of themeOptions.querySelectorAll('[data-theme]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.theme === currentTheme));
  }
  syncCodexLogos();
}

function isAgentInstalled(agent) {
  return agentStates[agent]?.installed !== false;
}

function syncAgentUI() {
  if (enabledAgents.length > 0 && !enabledAgents.includes(currentAgent)) {
    currentAgent = enabledAgents[0];
  }
  const cfg = activeAgent();
  document.title = `${cfg.name} · Agent CLI Sessions`;
  const tabMap = { codex: [agentCodex, badgeCodex], agy: [agentAgy, badgeAgy], pi: [agentPi, badgePi] };
  for (const [id, [btn, badge]] of Object.entries(tabMap)) {
    const enabled = enabledAgents.includes(id);
    btn.hidden = !enabled;
    btn.setAttribute('aria-pressed', String(currentAgent === id));
    if (!enabled) continue;
    if (!isAgentInstalled(id)) {
      badge.textContent = '未安装';
    } else {
      badge.textContent = activeCache[id] ? String(activeCache[id].length) : '—';
    }
  }
  archived.hidden = !cfg.supportsArchive || !isAgentInstalled(currentAgent);
  if (archived.hidden && view === 'archived') view = 'directory';
}

function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function directoryName(path) {
  return path ? (path.split(/[\\/]/).filter(Boolean).at(-1) || path) : '未知目录';
}

function formatPath(path) {
  if (!path) return '未知目录';
  if (!homeDir) return path;
  if (path === homeDir) return '~';
  if (path.startsWith(homeDir + '/')) return '~' + path.slice(homeDir.length);
  if (path.startsWith(homeDir + '\\')) return '~' + path.slice(homeDir.length);
  return path;
}

async function copyPathText(path) {
  if (!path) return;
  try {
    await navigator.clipboard.writeText(path);
    showToast('已复制路径');
  } catch {
    showToast('复制路径失败', true);
  }
}

function terminalName() {
  return terminal.selectedOptions[0]?.textContent?.trim() || terminal.value || '终端';
}

function formatRelativeTime(unixSec) {
  if (!unixSec) return '';
  const now = Date.now();
  const ms = unixSec * 1000;
  const diff = Math.max(0, Math.floor((now - ms) / 1000));
  if (diff < 45) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  const d = new Date(ms);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today.getTime() - 86400000);
  if (ms >= today.getTime()) return `${Math.floor(diff / 3600)} 小时前`;
  if (ms >= yesterday.getTime()) return `昨天 ${shortTime.format(d)}`;
  if (diff < 7 * 86400) return `${Math.floor(diff / 86400)} 天前`;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function showToast(message, isError = false) {
  const toast = element('div', '', `toast${isError ? ' is-error' : ''}`);
  toast.append(element('span', '', 'toast-dot'), element('span', message));
  toastRegion.append(toast);
  setTimeout(() => { if (toast.isConnected) toast.remove(); }, isError ? 4000 : 2400);
}

function sourceMeta(session) {
  const source = session.source || 'unknown';
  const originator = session.originator || '';
  if (source === 'pi') {
    return {
      icon: 'source-cli-icon',
      label: 'Pi CLI',
      title: originator ? `来源：Pi CLI（${originator}）` : '来源：Pi CLI',
    };
  }
  if (source === 'agy') {
    return {
      icon: 'source-cli-icon',
      label: 'AGY CLI',
      title: originator ? `来源：Antigravity CLI（${originator}）` : '来源：Antigravity CLI',
    };
  }
  if (source === 'cli') {
    return {
      icon: 'source-cli-icon',
      label: 'CLI',
      title: originator ? `来源：CLI（${originator}）` : '来源：CLI',
    };
  }
  if (source === 'vscode') {
    if (originator === 'codex-tui') {
      return { icon: 'source-cli-icon', label: 'TUI', title: '来源：codex-tui（source: vscode）' };
    }
    if (originator === 'Codex Desktop') {
      return { icon: 'source-desktop-icon', label: 'Desktop', title: '来源：Codex Desktop（source: vscode）' };
    }
    return {
      icon: 'source-ide-icon',
      label: 'VSCode',
      title: originator ? `来源：VSCode（${originator}）` : '来源：VSCode',
    };
  }
  if (source === 'exec') {
    return { icon: 'source-exec-icon', label: 'Exec', title: originator ? `来源：Exec（${originator}）` : '来源：Exec' };
  }
  if (source === 'appServer') {
    return { icon: 'source-other-icon', label: 'App Server', title: originator ? `来源：App Server（${originator}）` : '来源：App Server' };
  }
  if (source.startsWith('subAgent')) {
    const detail = source.includes(':') ? source.slice(source.indexOf(':') + 1) : '';
    const label = detail ? `SubAgent · ${detail}` : 'SubAgent';
    const title = detail
      ? `来源：子代理（${detail}${originator ? ` / ${originator}` : ''}）`
      : `来源：子代理${originator ? `（${originator}）` : ''}`;
    return { icon: 'source-subagent-icon', label, title };
  }
  return {
    icon: 'source-other-icon',
    label: source === 'unknown' ? '未知来源' : source,
    title: originator ? `来源：${source}（${originator}）` : `来源：${source}`,
  };
}

function openDirectory(path, isAvailable = true) {
  scope = path;
  agentLaunchers.hidden = !path || !isAvailable;
  directoryActionStatus.textContent = '';
  byID('directory-title').textContent = directoryName(path);
  const pathNode = byID('directory-path');
  pathNode.textContent = formatPath(path);
  pathNode.title = path || '';
  directoryCopyPath.hidden = !path;
  directoryDialog.showModal();
  render();
  syncCodexLogos();
}

function createBrandLogo(brand) {
  const img = element('img');
  img.alt = '';
  if (brand === 'codex') {
    img.className = 'codex-logo';
    img.src = isDarkMode() ? '/brands/codex-dark.png' : '/brands/codex-light.png';
  } else if (brand === 'agy') {
    img.src = '/brands/antigravity.svg';
  } else if (brand === 'pi') {
    img.src = '/brands/pi.svg';
  } else {
    return null;
  }
  return img;
}

function renderConfiguredControls() {
  // 目录弹窗顶部启动条
  directoryLauncherItems.replaceChildren(...launchers.map(l => {
    const btn = element('button', '', 'launch-chip');
    btn.type = 'button';
    btn.dataset.agent = l.id;
    btn.title = l.sub ? `启动 ${l.label}（${l.sub}）` : `启动 ${l.label}`;
    const logo = createBrandLogo(l.brand);
    if (logo) btn.append(logo);
    btn.append(element('span', l.label));
    if (l.sub && l.sub !== l.label) btn.append(element('span', l.sub, 'chip-sub'));
    return btn;
  }));

  // 新目录启动弹窗 Agent 网格
  launchAgentGrid.replaceChildren(...launchers.map(l => {
    const btn = element('button', '', 'agent-tile');
    btn.type = 'button';
    btn.dataset.chooseAgent = l.id;
    const logo = createBrandLogo(l.brand);
    if (logo) btn.append(logo);
    const info = element('div');
    info.append(element('strong', l.label));
    if (l.sub) info.append(element('span', l.sub));
    btn.append(info);
    return btn;
  }));

  // 常用目录
  launchFavoritesWrap.hidden = favoriteDirectories.length === 0;
  byID('launch-favorites').replaceChildren(
    ...favoriteDirectories.map(({ label, path }) => directoryShortcut(label, path)),
  );
  syncCodexLogos();
}

function syncITermModeVisibility() {
  itermModeSection.hidden = terminal.value !== 'iterm2';
}

function currentITermMode() {
  return terminal.value === 'iterm2' ? (itermModeSelect.value || 'window') : 'window';
}

async function loadAppConfig() {
  try {
    const response = await fetch('/api/config', { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    if (typeof data?.homeDir === 'string') {
      homeDir = data.homeDir;
    }
    if (data?.platform === 'windows') {
      const kbd = document.querySelector('.search-kbd');
      if (kbd) kbd.textContent = 'Ctrl+K';
    }
    if (Array.isArray(data?.terminals) && data.terminals.length > 0) {
      terminal.replaceChildren(...data.terminals.map(t => new Option(t.label, t.id)));
      const validIds = new Set(data.terminals.map(t => t.id));
      if (savedTerminal && validIds.has(savedTerminal)) {
        terminal.value = savedTerminal;
      } else if (data.defaultTerminal && validIds.has(data.defaultTerminal)) {
        terminal.value = data.defaultTerminal;
      } else {
        terminal.value = data.terminals[0].id;
      }
    }
    if (!savedITermMode && ['window', 'tab', 'by-directory'].includes(data?.itermMode)) {
      itermModeSelect.value = data.itermMode;
    }
    syncITermModeVisibility();
    if (Array.isArray(data?.agents) && data.agents.length > 0) {
      enabledAgents = data.agents.map(a => a.id);
      const nextStates = {};
      for (const a of data.agents) nextStates[a.id] = a;
      agentStates = nextStates;
    }
    if (Array.isArray(data?.launchers)) {
      launchers = data.launchers;
    }
    if (Array.isArray(data?.favoriteDirectories)) {
      favoriteDirectories = data.favoriteDirectories;
    }
  } catch {}
  syncAgentUI();
  renderConfiguredControls();
  render();
}

function directoryCard(cwd, items) {
  const latest = items[0];
  const hasQuick = Boolean(cwd && items.some(s => s.available));
  const card = element('div', '', `dir-card${hasQuick ? ' has-quick' : ' is-unavailable'}`);
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-haspopup', 'dialog');
  card.dataset.cwd = cwd;

  const head = element('div', '', 'dir-card-head');
  const countBadge = element('span', String(items.length), 'dir-count-badge');
  countBadge.title = `${items.length} 个会话`;
  const stats = element('div', '', 'dir-card-stats');
  if (!hasQuick) {
    stats.append(element('span', '目录失效', 'dir-unavailable-tag'));
  } else if (latest?.updatedAt) {
    const t = element('span', formatRelativeTime(latest.updatedAt), 'dir-time');
    t.title = dates.format(new Date(latest.updatedAt * 1000));
    stats.append(t);
  }
  head.append(countBadge, stats);

  const titleBlock = element('div', '', 'dir-title-block');
  titleBlock.append(element('div', directoryName(cwd), 'dir-name'));
  const pathRow = element('div', '', 'dir-path-row');
  const pathEl = element('code', formatPath(cwd), 'dir-path');
  pathEl.title = cwd || '';
  pathRow.append(pathEl);
  if (cwd) {
    const copyBtn = element('button', '', 'copy-path-btn');
    copyBtn.type = 'button';
    copyBtn.dataset.copyPath = cwd;
    copyBtn.title = '复制完整路径';
    copyBtn.setAttribute('aria-label', '复制完整路径');
    copyBtn.append(byID('copy-icon').content.cloneNode(true));
    pathRow.append(copyBtn);
  }
  titleBlock.append(pathRow);

  const foot = element('div', '', 'dir-card-foot');
  const latestEl = element('span', latest ? `最近：${latest.title}` : '', 'dir-latest');
  latestEl.title = latest?.title || '';
  foot.append(latestEl);

  const latestAvailable = items.find(s => s.available);
  if (hasQuick) {
    const quick = element('div', '', 'dir-quick-launch');
    quick.append(element('span', '快速启动', 'quick-label'));
    const btns = element('div', '', 'quick-btns');
    for (const qa of launchers) {
      const b = element('button', '', 'quick-btn');
      b.type = 'button';
      b.dataset.quickAgent = qa.id;
      const tip = qa.sub ? `${qa.label}（${qa.sub}）` : qa.label;
      b.title = `在 ${directoryName(cwd)} 启动 ${tip}`;
      b.setAttribute('aria-label', b.title);
      const logo = createBrandLogo(qa.brand);
      if (logo) b.append(logo);
      else b.append(element('span', qa.label.slice(0, 2)));
      if (qa.tag) {
        b.append(element('span', qa.tag, `quick-tag${qa.tag === '7' ? ' is-vendor' : ''}`));
      }
      btns.append(b);
    }
    if (latestAvailable) {
      if (launchers.length > 0) {
        btns.append(element('span', '', 'quick-sep'));
      }
      const resumeBtn = element('button', '', 'quick-btn is-resume');
      resumeBtn.type = 'button';
      resumeBtn.dataset.quickResume = latestAvailable.id;
      resumeBtn.title = `继续最近会话：${latestAvailable.title}`;
      resumeBtn.setAttribute('aria-label', resumeBtn.title);
      resumeBtn.append(byID('terminal-icon').content.cloneNode(true));
      btns.append(resumeBtn);
    }
    quick.append(btns);
    foot.append(quick);
  }

  card.append(head, titleBlock, foot);
  card.addEventListener('click', async event => {
    const cp = event.target.closest('[data-copy-path]');
    if (cp) {
      event.stopPropagation();
      copyPathText(cp.dataset.copyPath);
      return;
    }
    const qr = event.target.closest('[data-quick-resume]');
    if (qr && latestAvailable) {
      event.stopPropagation();
      qr.disabled = true;
      const selectedTerminal = terminal.value;
      const selectedName = terminalName();
      try {
        const params = new URLSearchParams({
          agent: currentAgent,
          terminal: selectedTerminal,
          itermMode: currentITermMode(),
        });
        const response = await fetch(`/api/sessions/${encodeURIComponent(latestAvailable.id)}/open?${params}`, { method: 'POST' });
        if (!response.ok) throw new Error((await response.text()).trim());
        showToast(`已在 ${selectedName} 继续会话`);
      } catch (err) {
        showToast(err.message || `无法打开 ${selectedName}`, true);
      } finally {
        qr.disabled = false;
      }
      return;
    }
    const qb = event.target.closest('[data-quick-agent]');
    if (qb) {
      event.stopPropagation();
      const agent = qb.dataset.quickAgent;
      qb.disabled = true;
      try {
        await launchAgent(cwd, agent, terminal.value);
        showToast(`已在 ${directoryName(cwd)} 启动 ${agent}`);
      } catch (err) {
        showToast(err.message || `无法启动 ${agent}`, true);
      } finally {
        qb.disabled = false;
      }
      return;
    }
    openDirectory(cwd, hasQuick);
  });
  card.addEventListener('keydown', event => {
    if (event.target === card && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      openDirectory(cwd, hasQuick);
    }
  });
  return card;
}

function sessionPreview(session) {
  const panel = element('section', '', 'session-preview');
  panel.id = `preview-${session.id}`;
  panel.hidden = true;
  panel.setAttribute('aria-label', '最近的对话');
  const hint = element('p', '', 'preview-hint');
  hint.setAttribute('role', 'status');
  const messages = element('ul', '', 'preview-messages');
  panel.append(hint, messages);

  const button = element('button', '', 'row-icon-btn');
  button.type = 'button';
  button.title = '按需预览对话';
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-controls', panel.id);
  button.setAttribute('aria-expanded', 'false');
  button.append(byID('preview-icon').content.cloneNode(true));

  let loaded = false;
  let fetching = false;
  button.addEventListener('click', async () => {
    panel.hidden = !panel.hidden;
    button.title = panel.hidden ? '按需预览对话' : '收起预览';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-expanded', String(!panel.hidden));
    if (panel.hidden || loaded || fetching) return;
    fetching = true;
    hint.textContent = '正在读取对话…';
    try {
      const response = await fetch(`/api/sessions/${encodeURIComponent(session.id)}/preview?agent=${encodeURIComponent(currentAgent)}`, { cache: 'no-store' });
      if (!response.ok) throw new Error((await response.text()).trim());
      const entries = await response.json();
      const assistantLabel = activeAgent().name;
      messages.replaceChildren(...entries.map(entry => {
        const isUser = entry.role === 'user';
        const message = element('li', '', `preview-message${isUser ? ' is-user' : ''}`);
        message.append(element('strong', isUser ? '你' : assistantLabel), element('p', entry.text));
        return message;
      }));
      hint.textContent = entries.length ? '最近的对话' : '此会话暂无可预览的文本。';
      loaded = true;
    } catch (error) {
      hint.textContent = error.message || '无法读取会话预览。';
    } finally {
      fetching = false;
    }
  });
  return { button, panel };
}

function buildRelationMaps(sessions) {
  const byId = new Map();
  const childCount = new Map();
  for (const s of sessions) byId.set(s.id, s);
  for (const s of sessions) {
    const ref = s.forkedFromId || s.parentId;
    if (ref) childCount.set(ref, (childCount.get(ref) || 0) + 1);
  }
  return { byId, childCount };
}

function focusRelatedSessions(parentId) {
  if (directoryDialog.open) directoryDialog.close();
  if (view === 'directory') view = 'recent';
  search.value = parentId;
  render();
  search.focus();
}

function sessionRow(session, showPath, selectable = false, relations = null, renamable = false) {
  const isSelected = selectable && selectedIds.has(session.id);
  const parentRef = session.forkedFromId || session.parentId || '';
  const isDerived = Boolean(parentRef) || (session.source || '').startsWith('subAgent');
  const li = element('li', '', `session-item${isSelected ? ' is-selected' : ''}${isDerived ? ' is-derived' : ''}`);
  const row = element('div', '', 'session-row');

  if (selectable) {
    row.classList.add('is-selectable');
    const checkbox = element('input', '', 'row-checkbox');
    checkbox.type = 'checkbox';
    checkbox.checked = isSelected;
    checkbox.setAttribute('aria-label', `选择会话 ${session.title}`);
    const setChecked = checked => {
      checkbox.checked = checked;
      if (checked) selectedIds.add(session.id);
      else selectedIds.delete(session.id);
      li.classList.toggle('is-selected', checked);
      updateBulkBar();
    };
    checkbox.addEventListener('change', () => setChecked(checkbox.checked));
    row.addEventListener('click', event => {
      if (event.target.closest('button, input, a')) return;
      if (window.getSelection()?.toString()) return;
      setChecked(!checkbox.checked);
    });
    row.append(checkbox);
  }

  const main = element('div', '', 'session-main');
  const titleEl = element('div', session.title, 'session-title');
  main.append(titleEl);

  if (renamable) {
    titleEl.classList.add('is-renamable');
    titleEl.title = '双击重命名';
    titleEl.addEventListener('dblclick', event => {
      event.stopPropagation();
      startInlineRename(session, titleEl);
    });
  }

  const metaLine = element('div', '', 'session-meta');
  const sm = sourceMeta(session);
  const srcPill = element('span', '', 'meta-pill');
  srcPill.title = sm.title;
  srcPill.append(byID(sm.icon).content.cloneNode(true), document.createTextNode(sm.label));
  metaLine.append(srcPill);

  if (showPath && session.cwd) {
    const p = element('span', formatPath(session.cwd), 'meta-path');
    p.title = session.cwd;
    metaLine.append(p);
  }
  if (session.branch) {
    const b = element('span', '', 'meta-pill branch');
    b.append(byID('branch-icon').content.cloneNode(true), document.createTextNode(session.branch));
    metaLine.append(b);
  }
  if (session.provider && session.provider !== 'openai') {
    metaLine.append(element('span', session.provider, 'meta-pill vendor'));
  }
  if (parentRef) {
    const parentObj = relations?.byId?.get(parentRef);
    const shortRef = parentObj ? parentObj.title.slice(0, 18) + (parentObj.title.length > 18 ? '…' : '') : parentRef.slice(0, 8);
    const prefix = session.forkedFromId ? '派生自' : '子会话 ·';
    const derivedBtn = element('button', `${prefix} ${shortRef}`, 'meta-pill derived');
    derivedBtn.type = 'button';
    derivedBtn.title = `点击筛选关联会话（父会话 ID: ${parentRef}）`;
    derivedBtn.addEventListener('click', e => {
      e.stopPropagation();
      focusRelatedSessions(parentRef);
    });
    metaLine.append(derivedBtn);
  }
  const kids = relations?.childCount?.get(session.id) || 0;
  if (kids > 0) {
    const kidsBtn = element('button', `含 ${kids} 个派生`, 'meta-pill derived');
    kidsBtn.type = 'button';
    kidsBtn.title = '点击筛选此会话及其派生子会话';
    kidsBtn.addEventListener('click', e => {
      e.stopPropagation();
      focusRelatedSessions(session.id);
    });
    metaLine.append(kidsBtn);
  }
  if (!session.available) {
    metaLine.append(element('span', '目录不可用', 'meta-pill warn'));
  }
  main.append(metaLine);

  const right = element('div', '', 'session-right');
  if (session.updatedAt) {
    const date = new Date(session.updatedAt * 1000);
    const time = element('time', formatRelativeTime(session.updatedAt), 'session-time');
    time.dateTime = date.toISOString();
    time.title = dates.format(date);
    right.append(time);
  }

  const controls = element('div', '', 'session-controls');
  const preview = sessionPreview(session);
  controls.append(preview.button);

  const actionsForView = activeAgent().supportsArchive
    ? (view === 'archived' ? [['unarchive', '取消归档']] : [['archive', '归档']])
    : [];
  actionsForView.push(['delete', '删除']);
  for (const [action, label] of actionsForView) {
    const btn = element('button', '', `row-icon-btn${action === 'delete' ? ' danger' : ''}`);
    btn.type = 'button';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.append(byID(`${action}-icon`).content.cloneNode(true));
    btn.addEventListener('click', () => {
      if (loadingCount > 0) return;
      if (action === 'delete') {
        openDeleteConfirm(session);
        return;
      }
      updateSession(session, action, label);
    });
    controls.append(btn);
  }

  if (session.available && view !== 'archived') {
    controls.append(element('span', '', 'ctrl-sep'));
    const openBtn = element('button', '', 'resume-btn');
    openBtn.type = 'button';
    openBtn.title = `在 ${terminalName()} 继续会话`;
    openBtn.append(byID('terminal-icon').content.cloneNode(true), element('span', '继续'));
    openBtn.addEventListener('click', async () => {
      openBtn.disabled = true;
      const selectedTerminal = terminal.value;
      const selectedName = terminalName();
      try {
        const params = new URLSearchParams({
          agent: currentAgent,
          terminal: selectedTerminal,
          itermMode: currentITermMode(),
        });
        const response = await fetch(`/api/sessions/${encodeURIComponent(session.id)}/open?${params}`, { method: 'POST' });
        if (!response.ok) throw new Error((await response.text()).trim());
        showToast(`已在 ${selectedName} 继续会话`);
      } catch (error) {
        showToast(error.message || `无法打开 ${selectedName}`, true);
      } finally {
        openBtn.disabled = false;
      }
    });
    controls.append(openBtn);
  }

  right.append(controls);
  row.append(main, right);
  li.append(row, preview.panel);
  return li;
}

function render() {
  syncAgentUI();
  const currentInfo = agentStates[currentAgent];
  if (currentInfo && !currentInfo.installed) {
    installGuide.hidden = false;
    status.hidden = true;
    directories.hidden = true;
    listSurface.hidden = true;
    countEl.textContent = '';
    const logo = createBrandLogo(currentAgent);
    installGuideIcon.replaceChildren(...(logo ? [logo] : []));
    installGuideTitle.textContent = `未检测到 ${currentInfo.name} CLI`;
    installGuideDesc.textContent = `在终端运行以下命令安装 ${currentInfo.name}，安装完成后点击重新检测即可加载会话：`;
    installGuideCmd.textContent = currentInfo.installCommand || '';
    installDocsLink.hidden = !currentInfo.docsUrl;
    if (currentInfo.docsUrl) installDocsLink.href = currentInfo.docsUrl;
    return;
  }
  installGuide.hidden = true;

  const sessions = currentSessions();
  const query = search.value.trim().toLowerCase();
  const byFolder = view === 'directory';
  const grouped = !query && byFolder;

  byDirectory.setAttribute('aria-pressed', String(byFolder));
  recent.setAttribute('aria-pressed', String(view === 'recent'));
  archived.setAttribute('aria-pressed', String(view === 'archived'));

  const relations = buildRelationMaps(sessions);
  const visible = query
    ? sessions.filter(session => {
        const sm = sourceMeta(session);
        return [session.title, session.cwd, session.branch, session.id, session.parentId, session.forkedFromId, session.source, session.originator, session.provider, sm.label]
          .some(value => value && value.toLowerCase().includes(query));
      })
    : sessions;

  const groups = new Map();
  if (grouped) {
    for (const s of visible) {
      if (!groups.has(s.cwd)) groups.set(s.cwd, []);
      groups.get(s.cwd).push(s);
    }
  }

  const hasData = grouped ? groups.size > 0 : visible.length > 0;
  directories.hidden = !grouped || !hasData;
  listSurface.hidden = grouped || !hasData;

  const selectable = !grouped && (view === 'recent' || view === 'archived');
  if (selectable) {
    const validIds = new Set(visible.map(s => s.id));
    for (const id of [...selectedIds]) {
      if (!validIds.has(id)) selectedIds.delete(id);
    }
    visibleListSessions = visible;
  } else {
    selectedIds.clear();
    visibleListSessions = [];
  }

  if (grouped) {
    countEl.textContent = groups.size ? `${groups.size} 个目录 · ${visible.length} 个会话` : '';
    directories.replaceChildren(...Array.from(groups, ([cwd, items]) => directoryCard(cwd, items)));
    list.replaceChildren();
    bulkBar.hidden = true;
  } else {
    countEl.textContent = visible.length ? `${visible.length} 个会话` : '';
    list.replaceChildren(...visible.map(session => sessionRow(session, true, selectable, relations)));
    directories.replaceChildren();
    bulkBar.hidden = !selectable || !hasData;
    if (selectable && hasData) updateBulkBar();
  }

  if (directoryDialog.open) {
    const scoped = sessions.filter(session => session.cwd === scope);
    byID('directory-count').textContent = scoped.length ? `${scoped.length} 个可复用会话` : '此目录暂无会话。';
    directorySessions.replaceChildren(...scoped.map(session => sessionRow(session, false, false, relations, true)));
  }

  const isLoadingCurrent = loadingCount > 0 && !hasData;
  status.hidden = hasData;
  if (!hasData) {
    if (isLoadingCurrent) {
      status.textContent = `正在读取 ${activeAgent().name} 会话…`;
    } else if (query) {
      status.textContent = '没有匹配的会话。';
    } else if (view === 'archived') {
      status.textContent = '没有已归档的会话。';
    } else {
      status.textContent = `没有找到 ${activeAgent().name} 会话。`;
    }
  }
}

function setSyncing(delta) {
  loadingCount = Math.max(0, loadingCount + delta);
  refresh.classList.toggle('is-spinning', loadingCount > 0);
  refresh.disabled = loadingCount > 0;
}

async function fetchAgent(agent, isArchived = false) {
  const params = new URLSearchParams({ agent });
  if (isArchived) params.set('archived', 'true');
  const response = await fetch(`/api/sessions?${params}`, { cache: 'no-store' });
  if (!response.ok) throw new Error((await response.text()).trim() || `无法读取 ${agentConfig[agent].name} 会话`);
  return response.json();
}

async function loadAgent(agent, isArchived = false, silent = false) {
  setSyncing(1);
  if (!silent) render();
  try {
    const data = await fetchAgent(agent, isArchived);
    if (isArchived) {
      archivedSessions = data;
      archivedLoaded = true;
    } else {
      activeCache[agent] = data;
    }
    render();
  } catch (error) {
    if (!silent && agent === currentAgent) {
      status.hidden = false;
      status.textContent = error.message || `无法读取 ${activeAgent().name} 会话。`;
      showToast(status.textContent, true);
    }
  } finally {
    setSyncing(-1);
    render();
  }
}

async function refreshAll() {
  const tasks = [];
  for (const agent of enabledAgents) {
    if (!isAgentInstalled(agent)) continue;
    tasks.push(loadAgent(agent, false, currentAgent !== agent));
  }
  if (view === 'archived' && currentAgent === 'codex' && enabledAgents.includes('codex') && isAgentInstalled('codex')) {
    tasks.push(loadAgent('codex', true, false));
  }
  await Promise.all(tasks);
}

async function startInlineRename(session, titleEl) {
  if (titleEl.dataset.editing === 'true') return;
  titleEl.dataset.editing = 'true';
  const original = session.title;
  const input = element('input', '', 'rename-input');
  input.type = 'text';
  input.value = original;
  input.maxLength = 200;
  input.setAttribute('aria-label', '重命名会话');

  let finished = false;
  const restore = text => {
    delete titleEl.dataset.editing;
    titleEl.textContent = text;
  };

  const commit = async () => {
    if (finished) return;
    finished = true;
    const nextTitle = input.value.trim();
    if (!nextTitle || nextTitle === original) {
      restore(original);
      return;
    }
    input.disabled = true;
    try {
      const response = await fetch(`/api/sessions/${encodeURIComponent(session.id)}/rename?agent=${encodeURIComponent(currentAgent)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: nextTitle }),
      });
      if (!response.ok) throw new Error((await response.text()).trim() || '重命名失败');
      const data = await response.json();
      const savedTitle = data?.title || nextTitle;
      session.title = savedTitle;
      for (const bucket of [activeCache[currentAgent], archivedSessions]) {
        if (!Array.isArray(bucket)) continue;
        const hit = bucket.find(item => item.id === session.id);
        if (hit) hit.title = savedTitle;
      }
      restore(savedTitle);
      render();
      showToast('已重命名会话');
    } catch (error) {
      restore(original);
      showToast(error.message || '无法重命名会话', true);
    }
  };

  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finished = true;
      restore(original);
    }
  });
  input.addEventListener('blur', () => { commit(); });

  titleEl.replaceChildren(input);
  input.focus();
  input.select();
}

async function updateSession(session, action, label) {
  setSyncing(1);
  try {
    const response = await fetch(`/api/sessions/${encodeURIComponent(session.id)}/${action}?agent=${encodeURIComponent(currentAgent)}`, { method: 'POST' });
    if (!response.ok) throw new Error((await response.text()).trim());
    if (view === 'archived') {
      archivedSessions = archivedSessions.filter(item => item.id !== session.id);
    } else if (activeCache[currentAgent]) {
      activeCache[currentAgent] = activeCache[currentAgent].filter(item => item.id !== session.id);
    }
    render();
    showToast(`已${label}「${session.title}」`);
    await loadAgent(currentAgent, view === 'archived', true);
  } catch (error) {
    showToast(error.message || `无法${label}会话`, true);
  } finally {
    setSyncing(-1);
  }
}

function updateBulkBar() {
  const total = visibleListSessions.length;
  const count = selectedIds.size;
  bulkSelectAll.checked = total > 0 && count === total;
  bulkSelectAll.indeterminate = count > 0 && count < total;
  bulkSelectLabel.textContent = count > 0 ? `已选 ${count} / ${total} 项` : `全选（${total}）`;
  bulkBar.classList.toggle('is-active', count > 0);
  bulkActions.hidden = count === 0;
  const supportsArchive = activeAgent().supportsArchive;
  bulkArchiveBtn.hidden = !supportsArchive;
  if (supportsArchive) {
    bulkArchiveBtn.textContent = view === 'archived' ? `批量取消归档 (${count})` : `批量归档 (${count})`;
  }
  bulkDeleteBtn.textContent = `批量删除 (${count})`;
  bulkArchiveBtn.disabled = loadingCount > 0;
  bulkDeleteBtn.disabled = loadingCount > 0;
}

async function runBulkAction(targets, action, label) {
  if (!targets.length || loadingCount > 0) return;
  setSyncing(1);
  updateBulkBar();
  const isArchivedView = view === 'archived';
  let succeeded = 0;
  let failed = 0;
  let firstError = '';
  try {
    for (const session of targets) {
      try {
        const response = await fetch(`/api/sessions/${encodeURIComponent(session.id)}/${action}?agent=${encodeURIComponent(currentAgent)}`, { method: 'POST' });
        if (!response.ok) throw new Error((await response.text()).trim());
        succeeded++;
        selectedIds.delete(session.id);
        if (isArchivedView) {
          archivedSessions = archivedSessions.filter(item => item.id !== session.id);
        } else if (activeCache[currentAgent]) {
          activeCache[currentAgent] = activeCache[currentAgent].filter(item => item.id !== session.id);
        }
      } catch (err) {
        failed++;
        if (!firstError && err?.message) firstError = err.message;
      }
    }
    render();
    if (failed === 0) {
      showToast(`已${label} ${succeeded} 个会话`);
    } else if (succeeded > 0) {
      showToast(`已${label} ${succeeded} 个，${failed} 个失败${firstError ? `：${firstError}` : ''}`, true);
    } else {
      showToast(firstError || `批量${label}失败`, true);
    }
    await loadAgent(currentAgent, isArchivedView, true);
  } finally {
    setSyncing(-1);
    render();
  }
}

function switchAgent(next) {
  if (currentAgent === next || !agentConfig[next] || !enabledAgents.includes(next)) return;
  currentAgent = next;
  selectedIds.clear();
  try { localStorage.setItem(KEYS.agent, next); } catch {}
  if (directoryDialog.open) directoryDialog.close();
  actionStatus.textContent = '';
  syncAgentUI();
  render();
  if (isAgentInstalled(next) && !activeCache[next]) loadAgent(next, false, false);
}

function switchView(next) {
  if (view === next) return;
  view = next;
  selectedIds.clear();
  actionStatus.textContent = '';
  render();
  if (next === 'archived' && !archivedLoaded) {
    loadAgent('codex', true, false);
  }
}

async function launchRequest(url, payload, signal) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  if (!response.ok) throw new Error((await response.text()).trim());
  return response.status === 204 ? null : response.json();
}

async function launchAgent(cwd, agent, target) {
  const result = await launchRequest('/api/agents/start', {
    cwd,
    agent,
    terminal: target,
    itermMode: currentITermMode(),
  });
  const path = result?.cwd ?? cwd;
  launchHistory = [path, ...launchHistory.filter(entry => entry !== path)].slice(0, 6);
  try { localStorage.setItem(KEYS.launchHistory, JSON.stringify(launchHistory)); } catch {}
}

async function openFolderInTerminal(cwd) {
  await launchRequest('/api/directories/open', {
    cwd,
    terminal: terminal.value,
    itermMode: currentITermMode(),
  });
}

directoryCopyPath.addEventListener('click', () => {
  if (scope) copyPathText(scope);
});

// 目录弹窗内启动工具
directoryTerminal.addEventListener('click', async () => {
  if (!scope) return;
  directoryTerminal.disabled = true;
  try {
    await openFolderInTerminal(scope);
    showToast(`已在 ${terminalName()} 打开目录`);
  } catch (error) {
    showToast(error.message || '无法打开终端', true);
  } finally {
    directoryTerminal.disabled = false;
  }
});

agentLaunchers.addEventListener('click', async event => {
  const option = event.target.closest('[data-agent]');
  if (!option || !scope || startingAgent) return;
  const agent = option.dataset.agent;
  startingAgent = true;
  option.disabled = true;
  try {
    await launchAgent(scope, agent, terminal.value);
    showToast(`已在 ${directoryName(scope)} 启动 ${agent}`);
  } catch (error) {
    showToast(error.message || `无法启动 ${agent}`, true);
  } finally {
    startingAgent = false;
    option.disabled = false;
  }
});

// 新目录启动弹窗
function updateLaunchControls() {
  const canOpen = !!launchPath.value.trim() && !submittingLaunch && !browsingDirectory;
  launchDirectoryTerminal.disabled = !canOpen;
  launchBrowse.disabled = submittingLaunch || !!browsingDirectory;
  launchPath.readOnly = submittingLaunch || !!browsingDirectory;
  byID('launch-close').disabled = submittingLaunch;
  for (const button of launchForm.querySelectorAll('[data-choose-agent]')) {
    button.disabled = submittingLaunch || !!browsingDirectory;
  }
}

function directoryShortcut(label, path) {
  const button = element('button', label, 'dir-tag');
  button.type = 'button';
  button.title = path;
  button.addEventListener('click', () => {
    if (launchPath.readOnly) return;
    launchPath.value = path;
    launchStatus.textContent = '';
    updateLaunchControls();
    launchPath.focus();
  });
  return button;
}

newDirectory.addEventListener('click', () => {
  launchPath.value = launchHistory[0] ?? '';
  launchStatus.textContent = '';
  updateLaunchControls();
  const paths = [...new Set([...launchHistory, ...currentSessions().map(s => s.cwd)])]
    .filter(Boolean).slice(0, 6);
  byID('launch-recent').hidden = paths.length === 0;
  byID('launch-recent-items').replaceChildren(...paths.map(path => directoryShortcut(directoryName(path), path)));
  launchDialog.showModal();
  syncCodexLogos();
});

launchBrowse.addEventListener('click', async () => {
  const picker = new AbortController();
  browsingDirectory = picker;
  updateLaunchControls();
  launchStatus.textContent = '';
  try {
    const result = await launchRequest('/api/directories/choose', { cwd: launchPath.value }, picker.signal);
    if (result?.cwd) launchPath.value = result.cwd;
  } catch (error) {
    if (!picker.signal.aborted) launchStatus.textContent = error.message;
  } finally {
    if (browsingDirectory === picker) browsingDirectory = null;
    updateLaunchControls();
    if (launchDialog.open && !picker.signal.aborted) launchPath.focus();
  }
});

launchDirectoryTerminal.addEventListener('click', async () => {
  submittingLaunch = true;
  updateLaunchControls();
  try {
    await openFolderInTerminal(launchPath.value);
    showToast(`已在 ${terminalName()} 打开目录`);
    launchDialog.close();
  } catch (error) {
    launchStatus.textContent = error.message || '无法打开终端。';
  } finally {
    submittingLaunch = false;
    updateLaunchControls();
  }
});

launchPath.addEventListener('input', () => {
  launchStatus.textContent = '';
  updateLaunchControls();
});

launchForm.addEventListener('click', async event => {
  const option = event.target.closest('[data-choose-agent]');
  if (!option || submittingLaunch || browsingDirectory) return;
  if (!launchPath.value.trim()) {
    launchStatus.textContent = '请先输入或选择工作目录。';
    launchPath.focus();
    return;
  }
  const agent = option.dataset.chooseAgent;
  submittingLaunch = true;
  updateLaunchControls();
  launchStatus.textContent = `正在启动 ${agent}…`;
  try {
    await launchAgent(launchPath.value, agent, terminal.value);
    showToast(`已在 ${terminalName()} 启动 ${agent}`);
    launchDialog.close();
  } catch (error) {
    launchStatus.textContent = error.message || '无法启动新会话。';
  } finally {
    submittingLaunch = false;
    updateLaunchControls();
  }
});

function openDeleteConfirm(targets) {
  const listTargets = Array.isArray(targets) ? targets : [targets];
  if (!listTargets.length) return;
  pendingDelete = listTargets;
  if (listTargets.length === 1) {
    const session = listTargets[0];
    confirmMessage.textContent = currentAgent === 'codex'
      ? `永久删除「${session.title}」及其派生子会话？此操作无法撤销。`
      : `永久删除「${session.title}」？此操作无法撤销。`;
  } else {
    confirmMessage.textContent = currentAgent === 'codex'
      ? `永久删除已选中的 ${listTargets.length} 个会话及其派生子会话？此操作无法撤销。`
      : `永久删除已选中的 ${listTargets.length} 个会话？此操作无法撤销。`;
  }
  confirmDialog.showModal();
  confirmCancel.focus();
}

function enableBackdropClose(dialog, canClose = () => true) {
  dialog.addEventListener('click', event => {
    if (event.target !== dialog || !canClose()) return;
    const rect = dialog.getBoundingClientRect();
    const inside = event.clientX >= rect.left && event.clientX <= rect.right
      && event.clientY >= rect.top && event.clientY <= rect.bottom;
    if (!inside) dialog.close();
  });
}

confirmCancel.addEventListener('click', () => confirmDialog.close());
confirmOk.addEventListener('click', () => {
  const targets = pendingDelete;
  pendingDelete = null;
  confirmDialog.close();
  if (!targets || !targets.length) return;
  if (targets.length === 1) updateSession(targets[0], 'delete', '删除');
  else runBulkAction(targets, 'delete', '删除');
});
confirmDialog.addEventListener('close', () => {
  pendingDelete = null;
});

bulkSelectAll.addEventListener('change', () => {
  if (bulkSelectAll.checked) {
    for (const s of visibleListSessions) selectedIds.add(s.id);
  } else {
    selectedIds.clear();
  }
  render();
});
bulkClearBtn.addEventListener('click', () => {
  selectedIds.clear();
  render();
});
bulkArchiveBtn.addEventListener('click', () => {
  const targets = visibleListSessions.filter(s => selectedIds.has(s.id));
  const action = view === 'archived' ? 'unarchive' : 'archive';
  const label = view === 'archived' ? '取消归档' : '归档';
  runBulkAction(targets, action, label);
});
bulkDeleteBtn.addEventListener('click', () => {
  const targets = visibleListSessions.filter(s => selectedIds.has(s.id));
  openDeleteConfirm(targets);
});

enableBackdropClose(directoryDialog);
enableBackdropClose(launchDialog, () => !submittingLaunch);
enableBackdropClose(confirmDialog);

launchDialog.addEventListener('close', () => {
  browsingDirectory?.abort();
  browsingDirectory = null;
});

directoryDialog.addEventListener('cancel', event => {
  if (directoryDialog.querySelector('.rename-input')) {
    event.preventDefault();
  }
});
directoryDialog.addEventListener('close', () => {
  scope = null;
  directorySessions.replaceChildren();
});

// 右侧设置抽屉
function setSettingsOpen(open) {
  settingsDrawer.classList.toggle('is-open', open);
  settingsDrawer.setAttribute('aria-hidden', String(!open));
  settingsBackdrop.hidden = !open;
  settingsBtn.setAttribute('aria-expanded', String(open));
}

settingsBtn.addEventListener('click', () => {
  setSettingsOpen(!settingsDrawer.classList.contains('is-open'));
});
settingsClose.addEventListener('click', () => setSettingsOpen(false));
settingsBackdrop.addEventListener('click', () => setSettingsOpen(false));

paletteOptions.addEventListener('click', event => {
  const btn = event.target.closest('[data-palette]');
  if (!btn) return;
  currentPalette = btn.dataset.palette;
  try { localStorage.setItem(KEYS.palette, currentPalette); } catch {}
  applyAppearance();
});

themeOptions.addEventListener('click', event => {
  const btn = event.target.closest('[data-theme]');
  if (!btn) return;
  currentTheme = btn.dataset.theme;
  try { localStorage.setItem(KEYS.theme, currentTheme); } catch {}
  applyAppearance();
});

darkQuery.addEventListener('change', applyAppearance);

// 顶栏与快捷键
agentCodex.addEventListener('click', () => switchAgent('codex'));
agentAgy.addEventListener('click', () => switchAgent('agy'));
agentPi.addEventListener('click', () => switchAgent('pi'));
byDirectory.addEventListener('click', () => switchView('directory'));
recent.addEventListener('click', () => switchView('recent'));
archived.addEventListener('click', () => switchView('archived'));
search.addEventListener('input', render);
terminal.addEventListener('change', () => {
  savedTerminal = terminal.value;
  try { localStorage.setItem(KEYS.terminal, terminal.value); } catch {}
  syncITermModeVisibility();
  for (const btn of document.querySelectorAll('.resume-btn')) {
    btn.title = `在 ${terminalName()} 继续会话`;
  }
});
itermModeSelect.addEventListener('change', () => {
  savedITermMode = itermModeSelect.value;
  try { localStorage.setItem(KEYS.itermMode, itermModeSelect.value); } catch {}
});
refresh.addEventListener('click', () => {
  actionStatus.textContent = '';
  refreshAll();
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && settingsDrawer.classList.contains('is-open')) {
    setSettingsOpen(false);
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    search.focus();
    search.select();
  } else if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    search.focus();
  }
});

installCopyBtn.addEventListener('click', async () => {
  const cmd = installGuideCmd.textContent.trim();
  if (!cmd) return;
  try {
    await navigator.clipboard.writeText(cmd);
    showToast('已复制安装命令');
  } catch {
    showToast('复制失败，请手动复制', true);
  }
});
installRecheckBtn.addEventListener('click', async () => {
  installRecheckBtn.disabled = true;
  try {
    await loadAppConfig();
    if (isAgentInstalled(currentAgent)) {
      await loadAgent(currentAgent, false, false);
      showToast(`已检测到 ${activeAgent().name} CLI`);
    } else {
      showToast(`仍未检测到 ${activeAgent().name} CLI，请确认已加入 PATH`, true);
    }
  } finally {
    installRecheckBtn.disabled = false;
  }
});

applyAppearance();
syncAgentUI();
syncITermModeVisibility();
renderConfiguredControls();
render();
loadAppConfig().then(() => refreshAll());

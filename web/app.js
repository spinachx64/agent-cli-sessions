const byID = id => document.getElementById(id);

const agentCodex = byID('agent-codex');
const agentAgy = byID('agent-agy');
const agentPi = byID('agent-pi');
const badgeCodex = byID('badge-codex');
const badgeAgy = byID('badge-agy');
const badgePi = byID('badge-pi');
const search = byID('search');
const terminal = byID('terminal');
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
const actionStatus = byID('action-status');
const directories = byID('directories');
const listSurface = byID('list-surface');
const list = byID('sessions');
const directoryDialog = byID('directory-dialog');
const directorySessions = byID('directory-sessions');
const directoryActionStatus = byID('directory-action-status');
const directoryTerminal = byID('directory-terminal');
const agentLaunchers = byID('agent-launchers');
const launchDialog = byID('launch-dialog');
const launchForm = byID('launch-form');
const launchPath = byID('launch-path');
const launchStatus = byID('launch-status');
const launchBrowse = byID('launch-browse');
const launchDirectoryTerminal = byID('launch-directory-terminal');
const confirmDialog = byID('confirm-dialog');
const confirmMessage = byID('confirm-message');
const confirmCancel = byID('confirm-cancel');
const confirmOk = byID('confirm-ok');
const toastRegion = byID('toast-region');

const KEYS = {
  terminal: 'codex-session.terminal',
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

const favoriteDirectories = [
  { label: 't7', path: '/Volumes/T7-Shield' },
  { label: 'zh-code', path: '/Users/spinach/Documents/code' },
  { label: 'dc', path: '/Users/spinach/Documents' },
  { label: 'agent-base', path: '/Users/spinach/Desktop/agent' },
  { label: 'repo', path: '/Volumes/T7-Shield/repo' },
];

const dates = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const shortTime = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' });
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

let currentAgent = 'codex';
let currentPalette = 'orange';
let currentTheme = 'system';
let launchHistory = [];
try {
  if (localStorage.getItem(KEYS.terminal) === 'terminal') terminal.value = 'terminal';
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

function syncAgentUI() {
  const cfg = activeAgent();
  document.title = `${cfg.name} · Agent Sessions`;
  agentCodex.setAttribute('aria-pressed', String(currentAgent === 'codex'));
  agentAgy.setAttribute('aria-pressed', String(currentAgent === 'agy'));
  agentPi.setAttribute('aria-pressed', String(currentAgent === 'pi'));
  archived.hidden = !cfg.supportsArchive;
  if (!cfg.supportsArchive && view === 'archived') view = 'directory';
  badgeCodex.textContent = activeCache.codex ? String(activeCache.codex.length) : '—';
  badgeAgy.textContent = activeCache.agy ? String(activeCache.agy.length) : '—';
  badgePi.textContent = activeCache.pi ? String(activeCache.pi.length) : '—';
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

function terminalName() {
  return terminal.selectedOptions[0].textContent.trim();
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
  byID('directory-path').textContent = path || '未知目录';
  directoryDialog.showModal();
  render();
  syncCodexLogos();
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
  const icon = element('span', '', 'dir-icon');
  icon.append(byID('folder-icon').content.cloneNode(true));
  const stats = element('div', '', 'dir-card-stats');
  if (!hasQuick) {
    stats.append(element('span', '目录失效', 'dir-unavailable-tag'));
  } else if (latest?.updatedAt) {
    const t = element('span', formatRelativeTime(latest.updatedAt), 'dir-time');
    t.title = dates.format(new Date(latest.updatedAt * 1000));
    stats.append(t);
  }
  stats.append(element('span', `${items.length} 个会话`, 'dir-count-pill'));
  head.append(icon, stats);

  const titleBlock = element('div', '', 'dir-title-block');
  titleBlock.append(element('div', directoryName(cwd), 'dir-name'));
  const pathEl = element('code', cwd || '未知目录', 'dir-path');
  pathEl.title = cwd || '';
  titleBlock.append(pathEl);

  const foot = element('div', '', 'dir-card-foot');
  const latestEl = element('span', latest ? `最近：${latest.title}` : '', 'dir-latest');
  latestEl.title = latest?.title || '';
  foot.append(latestEl);

  if (hasQuick) {
    const quick = element('div', '', 'dir-quick-launch');
    quick.append(element('span', '快速启动', 'quick-label'));
    const btns = element('div', '', 'quick-btns');
    const quickAgents = [
      { id: 'codex1', tip: 'codex1（openai）', logo: 'codex', tag: '1' },
      { id: 'codex7', tip: 'codex7（company）', logo: 'codex', tag: '7' },
      { id: 'agy1', tip: 'agy1（Antigravity）', logo: '/brands/antigravity.svg', tag: '' },
      { id: 'pi', tip: 'pi（Pi）', logo: '/brands/pi.svg', tag: '' },
    ];
    for (const qa of quickAgents) {
      const b = element('button', '', 'quick-btn');
      b.type = 'button';
      b.dataset.quickAgent = qa.id;
      b.title = `在 ${directoryName(cwd)} 启动 ${qa.tip}`;
      b.setAttribute('aria-label', b.title);
      if (qa.logo === 'codex') {
        const img = element('img', '', 'codex-logo');
        img.src = isDarkMode() ? '/brands/codex-dark.png' : '/brands/codex-light.png';
        img.alt = '';
        b.append(img);
      } else if (qa.logo) {
        const img = element('img');
        img.src = qa.logo;
        img.alt = '';
        b.append(img);
      }
      if (qa.tag) {
        b.append(element('span', qa.tag, `quick-tag${qa.tag === '7' ? ' is-vendor' : ''}`));
      }
      btns.append(b);
    }
    quick.append(btns);
    foot.append(quick);
  }

  card.append(head, titleBlock, foot);
  card.addEventListener('click', async event => {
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

function sessionRow(session, showPath) {
  const li = element('li', '', 'session-item');
  const row = element('div', '', 'session-row');

  const main = element('div', '', 'session-main');
  main.append(element('div', session.title, 'session-title'));

  const metaLine = element('div', '', 'session-meta');
  const sm = sourceMeta(session);
  const srcPill = element('span', '', 'meta-pill');
  srcPill.title = sm.title;
  srcPill.append(byID(sm.icon).content.cloneNode(true), document.createTextNode(sm.label));
  metaLine.append(srcPill);

  if (showPath && session.cwd) {
    metaLine.append(element('span', session.cwd, 'meta-path'));
  }
  if (session.branch) {
    const b = element('span', '', 'meta-pill branch');
    b.append(byID('branch-icon').content.cloneNode(true), document.createTextNode(session.branch));
    metaLine.append(b);
  }
  if (session.provider && session.provider !== 'openai') {
    metaLine.append(element('span', session.provider, 'meta-pill vendor'));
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
        const response = await fetch(`/api/sessions/${encodeURIComponent(session.id)}/open?agent=${encodeURIComponent(currentAgent)}&terminal=${encodeURIComponent(selectedTerminal)}`, { method: 'POST' });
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
  const sessions = currentSessions();
  const query = search.value.trim().toLowerCase();
  const byFolder = view === 'directory';
  const grouped = !query && byFolder;

  byDirectory.setAttribute('aria-pressed', String(byFolder));
  recent.setAttribute('aria-pressed', String(view === 'recent'));
  archived.setAttribute('aria-pressed', String(view === 'archived'));

  const visible = query
    ? sessions.filter(session => {
        const sm = sourceMeta(session);
        return [session.title, session.cwd, session.branch, session.id, session.source, session.originator, session.provider, sm.label]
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

  if (grouped) {
    countEl.textContent = groups.size ? `${groups.size} 个目录 · ${visible.length} 个会话` : '';
    directories.replaceChildren(...Array.from(groups, ([cwd, items]) => directoryCard(cwd, items)));
    list.replaceChildren();
  } else {
    countEl.textContent = visible.length ? `${visible.length} 个会话` : '';
    list.replaceChildren(...visible.map(session => sessionRow(session, true)));
    directories.replaceChildren();
  }

  if (directoryDialog.open) {
    const scoped = sessions.filter(session => session.cwd === scope);
    byID('directory-count').textContent = scoped.length ? `${scoped.length} 个可复用会话` : '此目录暂无会话。';
    directorySessions.replaceChildren(...scoped.map(session => sessionRow(session, false)));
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
  const tasks = [
    loadAgent('pi', false, currentAgent !== 'pi'),
    loadAgent('agy', false, currentAgent !== 'agy'),
    loadAgent('codex', false, currentAgent !== 'codex'),
  ];
  if (view === 'archived' && currentAgent === 'codex') {
    tasks.push(loadAgent('codex', true, false));
  }
  await Promise.all(tasks);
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

function switchAgent(next) {
  if (currentAgent === next || !agentConfig[next]) return;
  currentAgent = next;
  try { localStorage.setItem(KEYS.agent, next); } catch {}
  if (directoryDialog.open) directoryDialog.close();
  actionStatus.textContent = '';
  syncAgentUI();
  render();
  if (!activeCache[next]) loadAgent(next, false, false);
}

function switchView(next) {
  if (view === next) return;
  view = next;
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
  const result = await launchRequest('/api/agents/start', { cwd, agent, terminal: target });
  const path = result?.cwd ?? cwd;
  launchHistory = [path, ...launchHistory.filter(entry => entry !== path)].slice(0, 6);
  try { localStorage.setItem(KEYS.launchHistory, JSON.stringify(launchHistory)); } catch {}
}

async function openFolderInTerminal(cwd) {
  await launchRequest('/api/directories/open', { cwd, terminal: terminal.value });
}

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

byID('launch-favorites').replaceChildren(
  ...favoriteDirectories.map(({ label, path }) => directoryShortcut(label, path)),
);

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

function openDeleteConfirm(session) {
  pendingDelete = session;
  confirmMessage.textContent = currentAgent === 'codex'
    ? `永久删除「${session.title}」及其派生子会话？此操作无法撤销。`
    : `永久删除「${session.title}」？此操作无法撤销。`;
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
  const session = pendingDelete;
  pendingDelete = null;
  confirmDialog.close();
  if (session) updateSession(session, 'delete', '删除');
});
confirmDialog.addEventListener('close', () => {
  pendingDelete = null;
});

enableBackdropClose(directoryDialog);
enableBackdropClose(launchDialog, () => !submittingLaunch);
enableBackdropClose(confirmDialog);

launchDialog.addEventListener('close', () => {
  browsingDirectory?.abort();
  browsingDirectory = null;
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
  try { localStorage.setItem(KEYS.terminal, terminal.value); } catch {}
  for (const btn of document.querySelectorAll('.resume-btn')) {
    btn.title = `在 ${terminalName()} 继续会话`;
  }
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

applyAppearance();
syncAgentUI();
render();
refreshAll();

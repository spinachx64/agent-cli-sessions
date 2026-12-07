const byID = id => document.getElementById(id);
const pageTitle = byID('page-title');
const agentCodex = byID('agent-codex');
const agentAgy = byID('agent-agy');
const search = byID('search');
const recent = byID('recent');
const byDirectory = byID('by-directory');
const archived = byID('archived');
const directories = byID('directories');
const directoryDialog = byID('directory-dialog');
const directorySessions = byID('directory-sessions');
const directoryActionStatus = byID('directory-action-status');
const directoryTerminal = byID('directory-terminal');
const agentLaunchers = byID('agent-launchers');
const codexLaunchers = byID('codex-launchers');
const list = byID('sessions');
const status = byID('status');
const actionStatus = byID('action-status');
const refresh = byID('refresh');
const terminal = byID('terminal');
const terminalKey = 'codex-session.terminal';
const agentKey = 'codex-session.agent';
const launchHistoryKey = 'codex-session.launch-history';
const agentConfig = {
  codex: { name: 'Codex', pageTitle: 'Codex 会话', supportsArchive: true },
  agy: { name: 'Antigravity', pageTitle: 'Antigravity 会话', supportsArchive: false },
};
const favoriteDirectories = [
  { label: 't7', path: '/Volumes/T7-Shield' },
  { label: 'zh-code', path: '/Users/spinach/Documents/code' },
  { label: 'dc', path: '/Users/spinach/Documents' },
  { label: 'agent-base', path: '/Users/spinach/Desktop/agent' },
  { label: 'repo', path: '/Volumes/T7-Shield/repo' },
];
const newDirectory = byID('new-directory');
const launchDialog = byID('launch-dialog');
const launchForm = byID('launch-form');
const launchPath = byID('launch-path');
const launchStatus = byID('launch-status');
const launchBrowse = byID('launch-browse');
const launchCodex = byID('launch-codex');
const launchDirectoryTerminal = byID('launch-directory-terminal');
const dates = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

let currentAgent = 'codex';
let launchHistory = [];
try {
  if (localStorage.getItem(terminalKey) === 'terminal') terminal.value = 'terminal';
  if (localStorage.getItem(agentKey) === 'agy') currentAgent = 'agy';
  const stored = JSON.parse(localStorage.getItem(launchHistoryKey));
  if (Array.isArray(stored)) {
    launchHistory = stored.map(entry => typeof entry === 'string' ? entry : entry?.cwd)
      .filter(path => typeof path === 'string' && path).slice(0, 6);
  }
} catch {}

let sessions = [];
let scope = null;
let view = 'directory';
let startingAgent = false;
let browsingDirectory = null;
let submittingLaunch = false;

function activeAgent() {
  return agentConfig[currentAgent] || agentConfig.codex;
}

function syncAgentUI() {
  const cfg = activeAgent();
  document.title = cfg.pageTitle;
  pageTitle.textContent = cfg.pageTitle;
  agentCodex.setAttribute('aria-pressed', String(currentAgent === 'codex'));
  agentAgy.setAttribute('aria-pressed', String(currentAgent === 'agy'));
  archived.hidden = !cfg.supportsArchive;
  if (!cfg.supportsArchive && view === 'archived') view = 'directory';
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function terminalName() {
  return terminal.selectedOptions[0].textContent.trim();
}

function labelOpenButton(button) {
  button.title = `在 ${terminalName()} 打开`;
  button.setAttribute('aria-label', button.title);
}

function openDirectory(path) {
  scope = path;
  codexLaunchers.open = false;
  agentLaunchers.hidden = !path;
  directoryActionStatus.textContent = '';
  byID('directory-title').textContent = directoryName(path);
  byID('directory-path').textContent = path || '未知目录';
  directoryDialog.showModal();
  render();
}

function directoryCard(cwd, count) {
  const button = element('button', '', 'directory-card');
  button.type = 'button';
  button.dataset.cwd = cwd;
  button.setAttribute('aria-haspopup', 'dialog');
  const top = element('span', '', 'directory-card-top');
  const icon = element('span', '', 'directory-card-icon');
  icon.append(byID('folder-icon').content.cloneNode(true));
  top.append(icon, element('span', `${count} 个会话`, 'directory-card-count'));
  button.append(top, element('strong', directoryName(cwd)), element('code', cwd || '未知目录'));
  button.addEventListener('click', () => openDirectory(cwd));
  return button;
}

function render() {
  const query = search.value.trim().toLowerCase();
  const byFolder = view === 'directory';
  const grouped = !query && byFolder;
  const viewTitle = view === 'archived' ? '已归档' : '按更新时间倒序';
  byID('heading').textContent = query ? '搜索结果' : byFolder ? '工作目录' : viewTitle;
  byDirectory.setAttribute('aria-pressed', String(byFolder));
  recent.setAttribute('aria-pressed', String(view === 'recent'));
  archived.setAttribute('aria-pressed', String(view === 'archived'));
  byID('heading').closest('main').classList.toggle('directory-home', grouped);
  newDirectory.hidden = !grouped;
  directories.hidden = !grouped;
  list.hidden = grouped;
  const groups = new Map();
  if (grouped) {
    for (const {cwd} of sessions) groups.set(cwd, (groups.get(cwd) || 0) + 1);
  }
  directories.replaceChildren(...Array.from(groups, ([cwd, count]) => directoryCard(cwd, count)));

  const visible = query
    ? sessions.filter(session => {
        const meta = sourceMeta(session);
        return [session.title, session.cwd, session.branch, session.id, session.source, session.originator, meta.label]
          .some(value => value && value.toLowerCase().includes(query));
      })
    : sessions;
  const count = grouped ? groups.size : visible.length;
  byID('count').textContent = count ? `${count} 个${grouped ? '目录' : '会话'}` : '';
  list.replaceChildren(...(grouped ? [] : visible.map(session => sessionRow(session, true))));
  if (directoryDialog.open) {
    const scoped = sessions.filter(session => session.cwd === scope);
    const rowHadFocus = directorySessions.contains(document.activeElement);
    byID('directory-count').textContent = scoped.length ? `${scoped.length} 个会话` : '此目录暂无会话。';
    directorySessions.replaceChildren(...scoped.map(session => sessionRow(session, false)));
    if (rowHadFocus) directoryDialog.querySelector('.dialog-close').focus();
  }
  status.hidden = count > 0;
  status.textContent = query ? '没有匹配的会话。'
    : view === 'archived' ? '没有已归档的会话。' : `没有找到 ${activeAgent().name} 会话。`;
}

function directoryName(path) {
  return path.split(/[\\/]/).filter(Boolean).at(-1) || path || '未知目录';
}

function sessionPreview(session) {
  const panel = element('section', '', 'session-preview');
  panel.id = `preview-${session.id}`;
  panel.hidden = true;
  panel.setAttribute('aria-label', '最近的对话');
  panel.tabIndex = 0;
  const hint = element('p', '', 'preview-hint');
  hint.setAttribute('role', 'status');
  const messages = element('ul', '', 'preview-messages');
  panel.append(hint, messages);
  const button = element('button', '', 'icon-button preview-button');
  button.type = 'button';
  button.title = '预览会话';
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-controls', panel.id);
  button.setAttribute('aria-expanded', 'false');
  button.append(byID('preview-icon').content.cloneNode(true));

  let loaded = false;
  let fetching = false;
  button.addEventListener('click', async () => {
    panel.hidden = !panel.hidden;
    button.title = panel.hidden ? '预览会话' : '收起预览';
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
        const message = element('li', '', 'preview-message');
        message.append(element('strong', entry.role === 'user' ? '你' : assistantLabel), element('p', entry.text));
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

function sourceMeta(session) {
  const source = session.source || 'unknown';
  const originator = session.originator || '';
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
    return {
      icon: 'source-exec-icon',
      label: 'Exec',
      title: originator ? `来源：Exec（${originator}）` : '来源：Exec',
    };
  }
  if (source === 'appServer') {
    return {
      icon: 'source-other-icon',
      label: 'App Server',
      title: originator ? `来源：App Server（${originator}）` : '来源：App Server',
    };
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

function sessionRow(session, showPath) {
  const row = element('li', '');
  const record = element('div', '', 'record');
  const summary = element('div', '', 'record-summary');
  const meta = sourceMeta(session);
  const sourceBadge = element('span', meta.label, 'source-badge');
  sourceBadge.title = meta.title;
  sourceBadge.prepend(byID(meta.icon).content.cloneNode(true));
  let branch;
  if (session.branch) {
    branch = element('span', session.branch);
    branch.prepend(byID('branch-icon').content.cloneNode(true));
  }
  let vendor;
  if (session.provider && session.provider !== 'openai') {
    vendor = element('span', session.provider);
    vendor.prepend(byID('provider-icon').content.cloneNode(true));
  }
  const metadata = [sourceBadge, showPath && (session.cwd || '未知目录'), branch, vendor, !session.available && '目录不可用'].filter(Boolean);
  summary.append(element('strong', session.title));
  if (metadata.length) {
    const details = element('code', '', 'metadata');
    metadata.forEach((field, index) => {
      if (index) details.append(' · ');
      details.append(field);
    });
    summary.append(details);
  }
  const actions = element('div', '', 'record-actions');
  if (session.updatedAt) {
    const date = new Date(session.updatedAt * 1000);
    const time = element('time', dates.format(date));
    time.dateTime = date.toISOString();
    actions.append(time);
  }
  const feedback = element('p', '', 'open-status');
  feedback.setAttribute('role', 'status');
  const controls = element('div', '', 'record-controls');
  const preview = sessionPreview(session);
  const actionsForView = activeAgent().supportsArchive
    ? (view === 'archived' ? [['unarchive', '取消归档']] : [['archive', '归档']])
    : [];
  actionsForView.push(['delete', '删除']);
  for (const [action, label] of actionsForView) {
    const button = element('button', '', action === 'delete' ? 'icon-button danger-action' : 'icon-button');
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.append(byID(`${action}-icon`).content.cloneNode(true));
    button.addEventListener('click', () => {
      if (refresh.disabled) return;
      const deletePrompt = currentAgent === 'codex'
        ? `永久删除「${session.title}」及其派生子会话？此操作无法撤销。`
        : `永久删除「${session.title}」？此操作无法撤销。`;
      if (action === 'delete' && !confirm(deletePrompt)) return;
      updateSession(session, action, label);
    });
    controls.append(button);
  }
  controls.append(preview.button);
  if (session.available && view !== 'archived') {
    const button = element('button', '', 'icon-button open-button');
    button.type = 'button';
    labelOpenButton(button);
    button.append(byID('terminal-icon').content.cloneNode(true));
    button.addEventListener('click', async () => {
      button.disabled = true;
      const selectedTerminal = terminal.value;
      const selectedName = terminalName();
      feedback.textContent = `正在打开${selectedName}…`;
      try {
        const response = await fetch(`/api/sessions/${encodeURIComponent(session.id)}/open?agent=${encodeURIComponent(currentAgent)}&terminal=${encodeURIComponent(selectedTerminal)}`, { method: 'POST' });
        if (!response.ok) throw new Error((await response.text()).trim());
        feedback.textContent = '';
      } catch (error) {
        feedback.textContent = error.message || `无法打开${selectedName}。`;
      } finally {
        button.disabled = false;
      }
    });
    controls.append(button);
  }
  actions.append(controls);
  record.append(summary, actions);
  row.append(record, feedback, preview.panel);
  return row;
}

function setBusy(busy) {
  for (const control of [refresh, byDirectory, recent, archived, agentCodex, agentAgy]) control.disabled = busy;
}

async function updateSession(session, action, label) {
  setBusy(true);
  const feedback = directoryDialog.open ? directoryActionStatus : actionStatus;
  feedback.textContent = `正在${label}…`;
  try {
    const response = await fetch(`/api/sessions/${encodeURIComponent(session.id)}/${action}?agent=${encodeURIComponent(currentAgent)}`, { method: 'POST' });
    if (!response.ok) throw new Error((await response.text()).trim());
    sessions = sessions.filter(item => item.id !== session.id);
    render();
    feedback.textContent = '';
    await load();
  } catch (error) {
    (directoryDialog.open ? feedback : actionStatus).textContent = error.message || `无法${label}会话。`;
  } finally {
    setBusy(false);
  }
}

async function load() {
  setBusy(true);
  status.hidden = false;
  status.textContent = `正在读取 ${activeAgent().name} 会话…`;
  try {
    const params = new URLSearchParams({ agent: currentAgent });
    if (view === 'archived' && activeAgent().supportsArchive) params.set('archived', 'true');
    const response = await fetch(`/api/sessions?${params}`, { cache: 'no-store' });
    if (!response.ok) throw new Error((await response.text()).trim());
    sessions = await response.json();
    render();
  } catch (error) {
    status.hidden = false;
    status.textContent = error.message || `无法读取 ${activeAgent().name} 会话。`;
    if (directoryDialog.open) directoryActionStatus.textContent = status.textContent;
  } finally {
    setBusy(false);
  }
}

function switchAgent(next) {
  if (currentAgent === next || !agentConfig[next]) return;
  currentAgent = next;
  try { localStorage.setItem(agentKey, next); } catch {}
  if (directoryDialog.open) directoryDialog.close();
  actionStatus.textContent = '';
  syncAgentUI();
  sessions = [];
  render();
  load();
}

function switchView(next) {
  if (view === next) return;
  const reload = next === 'archived' || view === 'archived';
  view = next;
  actionStatus.textContent = '';
  if (reload) sessions = [];
  render();
  if (reload) load();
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
  try { localStorage.setItem(launchHistoryKey, JSON.stringify(launchHistory)); } catch {}
}

async function openFolderInTerminal(cwd, feedback) {
  feedback.textContent = `正在打开${terminalName()}…`;
  try {
    await launchRequest('/api/directories/open', { cwd, terminal: terminal.value });
    feedback.textContent = '';
  } catch (error) {
    feedback.textContent = error.message || '无法打开终端。';
  }
}

for (const button of [directoryTerminal, launchDirectoryTerminal]) {
  button.append(byID('terminal-icon').content.cloneNode(true));
}
directoryTerminal.addEventListener('click', async () => {
  if (!scope) return;
  directoryTerminal.disabled = true;
  try {
    await openFolderInTerminal(scope, directoryActionStatus);
  } finally {
    directoryTerminal.disabled = false;
  }
});

async function startAgent(option) {
  if (!scope || startingAgent) return;
  const agent = option.dataset.agent;
  startingAgent = true;
  const cwd = scope;
  const target = terminal.value;
  codexLaunchers.open = false;
  (codexLaunchers.contains(option) ? codexLaunchers.querySelector('summary') : option).focus();
  directoryActionStatus.textContent = `正在启动 ${agent}…`;
  try {
    await launchAgent(cwd, agent, target);
    if (directoryDialog.open && scope === cwd) directoryActionStatus.textContent = '';
  } catch (error) {
    if (directoryDialog.open && scope === cwd) {
      directoryActionStatus.textContent = error.message || `无法启动 ${agent}。`;
    }
  } finally {
    startingAgent = false;
  }
}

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

launchDirectoryTerminal.addEventListener('click', async () => {
  submittingLaunch = true;
  updateLaunchControls();
  try {
    await openFolderInTerminal(launchPath.value, launchStatus);
  } finally {
    submittingLaunch = false;
    updateLaunchControls();
  }
});

function directoryShortcut(label, path) {
  const button = element('button', label);
  button.type = 'button';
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
  launchCodex.open = false;
  updateLaunchControls();
  const paths = [...new Set([...launchHistory, ...sessions.map(session => session.cwd)])]
    .filter(Boolean).slice(0, 6);
  byID('launch-recent').hidden = paths.length === 0;
  byID('launch-recent-items').replaceChildren(...paths.map(path => {
    const button = directoryShortcut(directoryName(path), path);
    button.title = path;
    return button;
  }));
  launchDialog.showModal();
});

launchBrowse.addEventListener('click', async () => {
  const picker = new AbortController();
  browsingDirectory = picker;
  updateLaunchControls();
  launchStatus.textContent = '';
  try {
    const result = await launchRequest('/api/directories/choose', { cwd: launchPath.value }, picker.signal);
    if (result?.cwd) launchPath.value = result.cwd;
    launchStatus.textContent = '';
  } catch (error) {
    if (!picker.signal.aborted) launchStatus.textContent = error.message;
  } finally {
    if (browsingDirectory === picker) browsingDirectory = null;
    updateLaunchControls();
    if (launchDialog.open && !picker.signal.aborted) launchPath.focus();
  }
});

launchPath.addEventListener('input', () => {
  launchStatus.textContent = '';
  updateLaunchControls();
});
launchForm.addEventListener('click', event => {
  const option = event.target.closest('[data-choose-agent]');
  if (!launchCodex.contains(event.target) || option) launchCodex.open = false;
  if (option && launchCodex.contains(option)) launchCodex.querySelector('summary').focus();
  if (option) startAgentFromLaunchDialog(option.dataset.chooseAgent);
});
launchDialog.addEventListener('cancel', event => {
  if (submittingLaunch) event.preventDefault();
  else if (launchCodex.open) {
    event.preventDefault();
    launchCodex.open = false;
    launchCodex.querySelector('summary').focus();
  }
});
launchDialog.addEventListener('close', () => {
  browsingDirectory?.abort();
  browsingDirectory = null;
});
async function startAgentFromLaunchDialog(agent) {
  if (submittingLaunch || browsingDirectory) return;
  if (!launchPath.value.trim()) {
    launchStatus.textContent = '请先选择工作目录。';
    launchPath.focus();
    return;
  }
  submittingLaunch = true;
  updateLaunchControls();
  launchStatus.textContent = `正在启动 ${agent}…`;
  try {
    await launchAgent(launchPath.value, agent, terminal.value);
    launchDialog.close();
  } catch (error) {
    launchStatus.textContent = error.message || '无法启动新会话。';
  } finally {
    submittingLaunch = false;
    updateLaunchControls();
  }
}

agentCodex.addEventListener('click', () => switchAgent('codex'));
agentAgy.addEventListener('click', () => switchAgent('agy'));
byDirectory.addEventListener('click', () => switchView('directory'));
recent.addEventListener('click', () => switchView('recent'));
archived.addEventListener('click', () => switchView('archived'));
agentLaunchers.addEventListener('click', event => {
  const option = event.target.closest('[data-agent]');
  if (option) startAgent(option);
});
directoryDialog.addEventListener('click', event => {
  if (!codexLaunchers.contains(event.target)) codexLaunchers.open = false;
});
directoryDialog.addEventListener('cancel', event => {
  if (!codexLaunchers.open) return;
  event.preventDefault();
  codexLaunchers.open = false;
  codexLaunchers.querySelector('summary').focus();
});
directoryDialog.addEventListener('close', () => {
  const target = [...directories.children].find(button => button.dataset.cwd === scope);
  scope = null;
  directorySessions.replaceChildren();
  (target ?? search).focus();
});
search.addEventListener('input', render);
terminal.addEventListener('change', () => {
  try { localStorage.setItem(terminalKey, terminal.value); } catch {}
  for (const button of document.querySelectorAll('.open-button')) {
    labelOpenButton(button);
  }
});
refresh.addEventListener('click', () => {
  actionStatus.textContent = '';
  load();
});
syncAgentUI();
load();

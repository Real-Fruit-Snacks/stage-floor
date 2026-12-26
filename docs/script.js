(() => {
'use strict';

const $ = selector => document.querySelector(selector);
const root = document.documentElement;
const themeButton = $('#theme');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

// Browsers can stop scrolling as soon as the button edge comes into view.
const pageScroll = $('#page-scroll');
pageScroll.addEventListener('focusin', ({ target }) => {
  requestAnimationFrame(() => {
    if (target !== document.activeElement || !target.matches(':focus-visible')) return;
    const box = target.getBoundingClientRect();
    const panel = pageScroll.getBoundingClientRect();
    const gap = 12;
    if (box.height + 2 * gap > pageScroll.clientHeight) return;
    const above = Math.floor(box.top - panel.top - gap);
    const below = Math.ceil(box.bottom - panel.bottom + gap);
    if (above < 0 || below > 0) {
      pageScroll.scrollBy({ top: above < 0 ? above : below, behavior: 'instant' });
    }
  });
});

function setTheme(name) {
  // Switch foreground and background together, including in the transition snapshot.
  root.classList.add('theme-change');
  root.dataset.theme = name;
  $('[name=color-scheme]').content = name;
  $('[name=theme-color]').content = name === 'light' ? '#F5F7F9' : '#050507';
  themeButton.ariaLabel = themeButton.title = name === 'light' ? 'Use dark theme' : 'Use light theme';
  root.getBoundingClientRect();
  root.classList.remove('theme-change');
}
themeButton.addEventListener('click', async () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem('rfs-theme', next);
    localStorage.setItem('color-scheme', next);
  } catch {}
  if (reduced.matches || !document.startViewTransition) return setTheme(next);
  const rect = themeButton.getBoundingClientRect();
  const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
  const radius = Math.ceil(Math.hypot(Math.max(x, innerWidth-x), Math.max(y, innerHeight-y)));
  const transition = document.startViewTransition(() => setTheme(next));
  try {
    await transition.ready;
    root.animate({clipPath: [0,radius].map(r => `circle(${r}px at ${x}px ${y}px)`)},
      {duration: 440, easing: 'ease-out', pseudoElement: '::view-transition-new(root)'});
  } catch { /* A second click can supersede the transition. */ }
});
// The light sky waits until someone reaches for the button, so most visits never download it.
for (const type of ['pointerenter', 'focus']) {
  themeButton.addEventListener(type, () => { $('.sky .only-light').loading = 'eager'; }, { once: true });
}
window.addEventListener('storage', e => {
  if (['rfs-theme','color-scheme'].includes(e.key) && ['light','dark'].includes(e.newValue)
      && root.dataset.theme !== e.newValue) setTheme(e.newValue);
});


const all = selector => [...document.querySelectorAll(selector)];
function press(group, button) {
  for (const choice of all(group)) choice.setAttribute('aria-pressed', String(choice === button));
}

setTheme(root.dataset.theme);

const copyButton = $('#copy');
const copyLabel = RFS.reserveLabel(copyButton.querySelector('span'), 'Copied', 'Copy manually');
const copyStatus = $('#rfs-toast');
let copyTimer;
let copyRequest = 0;

function setCopyLabel(label, icon) {
  copyLabel.textContent = label;
  copyButton.querySelector('use').setAttribute('href', 'assets/rfs-icons.svg#rfs-i-' + icon);
}
function resetCopy() {
  copyRequest++;
  clearTimeout(copyTimer);
  setCopyLabel('Copy command', 'copy');
  copyButton.classList.remove('is-copied');
  copyStatus.className = 'visually-hidden';
  copyStatus.textContent = '';
}
copyButton.addEventListener('click', async () => {
  resetCopy();
  // A permission prompt can outlive the selected example.
  const request = copyRequest;
  const source = $('#command');
  try {
    await navigator.clipboard.writeText(source.textContent);
  } catch {
    if (request !== copyRequest) return;
    window.getSelection().selectAllChildren(source);
    setCopyLabel('Copy manually', 'alert-triangle');
    copyStatus.className = 'rfs-toast is-warn';
    copyStatus.textContent = '[!] Clipboard access unavailable. Copy the selected command using your browser.';
    copyTimer = setTimeout(resetCopy, 6500);
    return;
  }
  if (request !== copyRequest) return;
  setCopyLabel('Copied', 'check-circle');
  copyButton.classList.add('is-copied');
  copyStatus.textContent = '[ok] Command copied.';
  copyTimer = setTimeout(resetCopy, 3000);
});

// Keep screenshots as ordinary links when JavaScript or dialog support is unavailable.
function bindChoices(selector, activate) {
  const buttons = all(selector);
  const choose = button => {
    press(selector, button);
    activate(button);
  };
  buttons.forEach((button, i) => {
    button.addEventListener('click', () => choose(button));
    button.addEventListener('keydown', event => {
      const keys = {Home: 0, End: buttons.length - 1, ArrowRight: i + 1,
        ArrowLeft: i - 1, ArrowUp: i - 1, ArrowDown: i + 1};
      if (event.altKey || event.ctrlKey || event.metaKey || !Object.hasOwn(keys, event.key)) return;
      event.preventDefault();
      const next = buttons[(buttons.length + keys[event.key]) % buttons.length];
      next.focus();
      choose(next);
    });
  });
  choose(buttons[0]);
}

// Measure the actual alternate captions at the reader's current width and text size.
const viewButtons = all('[data-stage-tab]');
const choice = $('#view-choice');
for (const button of viewButtons) {
  choice.add(new Option(button.textContent.trim(), button.dataset.stageTab));
}
for (const tag of ['h3', 'p']) {
  const fields = all('.surface figcaption ' + tag);
  const alternatives = fields.map(field => field.textContent);
  for (const field of fields) RFS.reserveLabel(field, ...alternatives);
}
bindChoices('[data-stage-tab]', button => {
  for (const panel of all('.surface')) panel.hidden = panel.id !== button.getAttribute('aria-controls');
  choice.value = button.dataset.stageTab;
});
function stepView(direction) {
  viewButtons[(choice.selectedIndex + direction + viewButtons.length) % viewButtons.length].click();
}
choice.addEventListener('change', () => stepView(0));
$('#previous-view').addEventListener('click', () => stepView(-1));
$('#next-view').addEventListener('click', () => stepView(1));

// Keep keyboard focus on the same choice when text scaling swaps the controls.
let focusedChoice;
document.addEventListener('focusin', event => {
  focusedChoice = event.target.closest('.surface-tabs, .view-picker');
});
document.addEventListener('focusout', event => {
  if (focusedChoice?.getClientRects().length && !event.relatedTarget) focusedChoice = null;
});
new ResizeObserver(() => {
  if (focusedChoice && !focusedChoice.getClientRects().length) {
    const next = choice.getClientRects().length ? choice : viewButtons[choice.selectedIndex];
    next.focus({preventScroll: true});
  }
}).observe($('.surface-tabs'));

const diagram = $('.topo-svg');
const info = $('#node-info');
const nodes = {
  server: [info.querySelector('h3').textContent, info.querySelector('p').textContent, info.querySelector('code').textContent],
  client: ['Stage Floor client',
    'The studio shows project activity, diffs and approvals. Preferences stay on this device. You can return to the sandbox from the connection menu.',
    'http://127.0.0.1:5174'],
  hive: ['Local Hive',
    'Share tasks, notes and handoffs across tools on the same machine. The optional Hive service uses SQLite and exposes 15 MCP tools.',
    '~/.stage-floor/hive.db']
};
const nodeFields = ['h3', 'p', 'code'].map((selector, i) =>
  RFS.reserveLabel(info.querySelector(selector), ...Object.values(nodes).map(row => row[i])));
bindChoices('[data-topo]', button => {
  const key = button.dataset.topo;
  for (const node of diagram.querySelectorAll('[data-topo-svg]')) {
    node.classList.toggle('selected', key === node.dataset.topoSvg);
  }
  nodeFields.forEach((field, i) => { field.textContent = nodes[key][i]; });
});
diagram.addEventListener('click', event => {
  const region = event.target.closest('[data-topo-svg]');
  if (region) document.querySelector('[data-topo="' + region.dataset.topoSvg + '"]').click();
});

const viewer = $('#viewer');
const picture = $('#full-image');
const pan = $('#image-pan');
const zoom = $('#zoom');
const zoomLabel = RFS.reserveLabel(zoom, 'Fit image');
const viewerTitle = RFS.reserveLabel($('#viewer-title'), ...viewButtons.map(b => b.textContent.trim()));
function magnify(on) {
  zoom.setAttribute('aria-pressed', String(on));
  zoomLabel.textContent = on ? 'Fit image' : 'Zoom in';
  pan.classList.toggle('zoomed', on);
  pan.scrollTo(0, 0);
}
function themedImage(link) {
  return link.querySelector('.only-' + root.dataset.theme);
}
function updateImages() {
  for (const link of all('.screenshot')) {
    link.href = themedImage(link).src;
    if (viewer.open && !link.closest('figure').hidden) picture.src = link.href;
  }
}
updateImages();
new MutationObserver(updateImages).observe(root, {attributes: true, attributeFilter: ['data-theme']});

for (const link of all('.screenshot')) {
  link.addEventListener('click', event => {
    if (!viewer.showModal || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    const source = themedImage(link);
    viewerTitle.textContent = choice.selectedOptions[0].textContent;
    picture.src = source.src;
    picture.alt = source.alt;
    magnify(false);
    viewer.showModal();
  });
}
$('#close').addEventListener('click', () => viewer.close());
viewer.addEventListener('click', event => {
  if (event.target !== viewer) return;
  const box = viewer.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right ||
      event.clientY < box.top || event.clientY > box.bottom) viewer.close();
});
zoom.addEventListener('click', () => {
  magnify(!pan.classList.contains('zoomed'));
  pan.focus({preventScroll: true});
});

// Touch and keyboard use the browser's native scrolling. Allow mouse dragging as well.
let drag;
pan.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'mouse' || event.button !== 0 || !pan.classList.contains('zoomed')) return;
  if (event.target !== picture) return;
  event.preventDefault();
  pan.setPointerCapture(event.pointerId);
  drag = {x: event.clientX + pan.scrollLeft, y: event.clientY + pan.scrollTop};
});
pan.addEventListener('pointermove', event => {
  if (drag && pan.hasPointerCapture(event.pointerId)) pan.scrollTo(drag.x - event.clientX, drag.y - event.clientY);
});
pan.addEventListener('lostpointercapture', () => { drag = null; });
root.classList.add('ready');
})();

const SUPABASE_URL = 'https://eufnivhforlwhputpuon.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_sAiL0rK68rg-Axk6gea4dw_skM1FUj4';
const STORAGE_PREFIX = 'poe2_kerpola_v1_';

let GUIDE_DATA = null;
let syncTimer = null;
let toastTimer = null;

const state = {
  syncKey: 'kerpola-act3',
  activeTab: 'audit',
  checked: {},
  selectedBudget: 'small',
  notes: '',
  snapshot: null,
  updatedAt: null,
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function getStorageKey(syncKey) {
  return `${STORAGE_PREFIX}${syncKey}`;
}

function readSyncKeyFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const raw = (params.get('sync') || '').trim();
  if (raw.length >= 6 && raw.length <= 64) {
    return raw;
  }
  return null;
}

function loadLocal() {
  try {
    const raw = localStorage.getItem(getStorageKey(state.syncKey));
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved && typeof saved === 'object') {
      state.checked = saved.checked && typeof saved.checked === 'object' ? saved.checked : {};
      state.selectedBudget = ['zero', 'small', 'medium'].includes(saved.selectedBudget) ? saved.selectedBudget : 'small';
      state.notes = typeof saved.notes === 'string' ? saved.notes : '';
      state.snapshot = saved.snapshot && typeof saved.snapshot === 'object' ? saved.snapshot : null;
      state.updatedAt = saved.updatedAt || null;
    }
  } catch (err) {
    console.warn('localStorage load failed:', err);
  }
}

function saveLocal() {
  try {
    localStorage.setItem(
      getStorageKey(state.syncKey),
      JSON.stringify({
        checked: state.checked,
        selectedBudget: state.selectedBudget,
        notes: state.notes,
        snapshot: state.snapshot,
        updatedAt: state.updatedAt,
      })
    );
  } catch (err) {
    console.warn('localStorage save failed:', err);
  }
}

function setSyncStatus(mode, text) {
  const dot = document.getElementById('sync-dot');
  const mDot = document.getElementById('sync-modal-dot');
  const label = document.getElementById('sync-label');
  const statusText = document.getElementById('sync-status-text');
  for (const d of [dot, mDot]) {
    if (!d) continue;
    d.classList.remove('synced', 'error');
    if (mode === 'synced') d.classList.add('synced');
    if (mode === 'error') d.classList.add('error');
  }
  if (label) {
    label.textContent = mode === 'synced' ? 'Synced' : mode === 'saving' ? 'Sync…' : 'Sync';
  }
  if (statusText) statusText.textContent = text;
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = msg;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 2200);
}

function supabaseHeaders(extra = {}) {
  return {
    apikey: SUPABASE_PUBLISHABLE_KEY,
    Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function pullFromSupabase() {
  if (!state.syncKey || state.syncKey.length < 6) return;
  setSyncStatus('saving', `Lade Stand für „${state.syncKey}“…`);
  try {
    const url = `${SUPABASE_URL}/rest/v1/guide_progress?sync_key=eq.${encodeURIComponent(state.syncKey)}&select=*`;
    const res = await fetch(url, { headers: supabaseHeaders() });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    if (rows && rows.length > 0) {
      const row = rows[0];
      const remoteTs = row.updated_at ? Date.parse(row.updated_at) : 0;
      const localTs = state.updatedAt ? Date.parse(state.updatedAt) : 0;
      if (!localTs || remoteTs >= localTs) {
        state.checked = row.checked_items && typeof row.checked_items === 'object' ? row.checked_items : {};
        state.selectedBudget = ['zero', 'small', 'medium'].includes(row.selected_budget) ? row.selected_budget : 'small';
        state.notes = typeof row.notes === 'string' ? row.notes : '';
        if (row.character_snapshot && typeof row.character_snapshot === 'object') {
          state.snapshot = row.character_snapshot;
        }
        state.updatedAt = row.updated_at || new Date().toISOString();
        saveLocal();
        renderAll();
        setSyncStatus('synced', `Synchronisiert (${state.syncKey}) · ${formatTime(state.updatedAt)}`);
      } else {
        await pushToSupabase();
      }
    } else {
      await pushToSupabase();
    }
  } catch (err) {
    console.warn('Supabase pull failed:', err);
    setSyncStatus('error', 'Offline / Sync nicht erreichbar (lokal gespeichert)');
  }
}

async function pushToSupabase() {
  if (!state.syncKey || state.syncKey.length < 6) return;
  setSyncStatus('saving', 'Speichere in Supabase…');
  try {
    const nowIso = new Date().toISOString();
    state.updatedAt = nowIso;
    saveLocal();
    const url = `${SUPABASE_URL}/rest/v1/guide_progress?on_conflict=sync_key`;
    const res = await fetch(url, {
      method: 'POST',
      headers: supabaseHeaders({ Prefer: 'resolution=merge-duplicates,return=representation' }),
      body: JSON.stringify({
        sync_key: state.syncKey,
        checked_items: state.checked,
        selected_budget: state.selectedBudget,
        notes: state.notes,
        character_snapshot: state.snapshot,
        updated_at: nowIso,
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    setSyncStatus('synced', `Synchronisiert (${state.syncKey}) · ${formatTime(nowIso)}`);
  } catch (err) {
    console.warn('Supabase push failed:', err);
    setSyncStatus('error', 'Offline / Sync fehlgeschlagen (lokal gespeichert)');
  }
}

function scheduleSync() {
  state.updatedAt = new Date().toISOString();
  saveLocal();
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    pushToSupabase();
  }, 450);
}

function formatTime(iso) {
  try {
    return new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function getAllCheckIds() {
  if (!GUIDE_DATA) return [];
  const audit = GUIDE_DATA.auditItems.map((i) => i.id);
  const rot = GUIDE_DATA.rotation.weaponSetSetup.map((i) => i.id);
  const gems = GUIDE_DATA.gems.filter((g) => g.priority !== 'ok').map((g) => g.id);
  const gear = GUIDE_DATA.gearTiers.flatMap((t) => t.items.map((i) => i.id));
  const ver = GUIDE_DATA.verification.map((i) => i.id);
  return { audit, rot, gems, gear, ver, all: [...audit, ...rot, ...gems, ...gear, ...ver] };
}

function countDone(ids) {
  return ids.filter((id) => Boolean(state.checked[id])).length;
}

function resClass(val, isChaos = false) {
  if (isChaos) return val >= 20 ? 'good' : val >= 0 ? 'warn' : 'bad';
  if (val >= 70) return 'good';
  if (val >= 40) return 'warn';
  return 'bad';
}

function renderHeader() {
  const snap = state.snapshot || GUIDE_DATA.initialSnapshot;
  document.getElementById('char-name').textContent = snap.name || 'Kerpola';
  document.getElementById('char-badge').textContent = `Lvl ${snap.level} ${snap.ascendancy || 'Lich'}`;
  document.getElementById('char-subtitle').textContent = GUIDE_DATA.meta.subtitle;

  const strip = document.getElementById('stat-strip');
  strip.innerHTML = '';
  const pills = [
    { lbl: 'DPS', val: `${Math.round(snap.combinedDps || 0).toLocaleString('de-DE')}`, cls: 'dps' },
    { lbl: 'HP', val: `${snap.life}`, cls: snap.life >= 800 ? 'good' : '' },
    { lbl: 'ES', val: `${snap.es}`, cls: snap.es >= 800 ? 'good' : '' },
    { lbl: 'F', val: `${snap.res.fire}%`, cls: resClass(snap.res.fire) },
    { lbl: 'C', val: `${snap.res.cold}%`, cls: resClass(snap.res.cold) },
    { lbl: 'L', val: `${snap.res.lightning}%`, cls: resClass(snap.res.lightning) },
    { lbl: 'Ch', val: `${snap.res.chaos}%`, cls: resClass(snap.res.chaos, true) },
  ];
  for (const p of pills) {
    const node = el('div', `stat-pill ${p.cls}`.trim());
    node.append(el('span', 's-lbl', p.lbl), el('span', 's-val', p.val));
    strip.appendChild(node);
  }

  const groups = getAllCheckIds();
  const done = countDone(groups.all);
  const total = groups.all.length;
  const pct = total ? Math.round((done / total) * 100) : 0;

  document.getElementById('progress-text').textContent = `${done} / ${total} Schritte erledigt`;
  document.getElementById('progress-pct').textContent = `${pct} %`;
  document.getElementById('progress-fill').style.width = `${pct}%`;
  document.getElementById('progress-track').setAttribute('aria-valuenow', String(pct));

  document.getElementById('badge-audit').textContent = `${countDone(groups.audit)}/${groups.audit.length}`;
  document.getElementById('badge-rotation').textContent = `${countDone(groups.rot)}/${groups.rot.length}`;
  document.getElementById('badge-gems').textContent = `${countDone(groups.gems)}/${groups.gems.length}`;
  document.getElementById('badge-gear').textContent = `${countDone(groups.gear)}/${groups.gear.length}`;
}

function makeCheckCard(id, { pills = [], title, desc, action, extraNode } = {}) {
  const checked = Boolean(state.checked[id]);
  const label = el('label', `check-card${checked ? ' checked' : ''}`);
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.className = 'check-input';
  cb.checked = checked;
  cb.dataset.checkId = id;
  cb.addEventListener('change', () => {
    state.checked[id] = cb.checked;
    label.classList.toggle('checked', cb.checked);
    renderHeader();
    scheduleSync();
  });

  const body = el('div', 'check-content');
  if (pills.length) {
    const row = el('div', 'pill-row');
    for (const p of pills) row.appendChild(el('span', `tag ${p.cls}`, p.text));
    body.appendChild(row);
  }
  body.appendChild(el('p', 'check-title', title));
  if (desc) body.appendChild(el('p', 'check-desc', desc));
  if (action) body.appendChild(el('p', 'check-action', action));
  if (extraNode) body.appendChild(extraNode);

  label.append(cb, body);
  return label;
}

function renderAudit() {
  const panel = document.getElementById('panel-audit');
  panel.innerHTML = '';

  const warn = el('div', 'card card-warning');
  warn.append(el('h3', '', `⛔ ${GUIDE_DATA.bugWarning.title}`), el('p', '', GUIDE_DATA.bugWarning.text));
  panel.appendChild(warn);

  const head = el('div', 'section-heading');
  head.append(el('h2', '', '5 Hauptursachen für deinen niedrigen DPS'), el('span', 'section-meta', 'Sofort abhaken'));
  panel.appendChild(head);

  for (const item of GUIDE_DATA.auditItems) {
    const sevCls = item.severity === 'critical' ? 'tag-critical' : 'tag-high';
    panel.appendChild(
      makeCheckCard(item.id, {
        pills: [{ text: item.badge, cls: sevCls }],
        title: item.title,
        desc: item.summary,
        action: `→ Fix: ${item.action}`,
      })
    );
  }

  const vHead = el('div', 'section-heading');
  vHead.append(el('h2', '', 'Verifikations-Checkliste'), el('span', 'section-meta', 'Nach den Fixes'));
  panel.appendChild(vHead);

  for (const v of GUIDE_DATA.verification) {
    panel.appendChild(
      makeCheckCard(v.id, {
        pills: [{ text: 'Check', cls: 'tag-ok' }],
        title: v.title,
        desc: v.detail,
      })
    );
  }
}

function renderRotation() {
  const panel = document.getElementById('panel-rotation');
  panel.innerHTML = '';

  const mech = el('div', 'card card-chaos');
  mech.append(el('h3', '', `✨ ${GUIDE_DATA.rotation.mechanic.title}`), el('p', '', GUIDE_DATA.rotation.mechanic.text));
  panel.appendChild(mech);

  // Quick-glance Boss Spickzettel
  const bossCard = el('div', 'card boss-card');
  const bHead = el('div', 'section-heading');
  bHead.style.marginTop = '0';
  bHead.append(el('h2', '', 'Boss-Rotation Spickzettel'), el('span', 'tag tag-gold', 'Single Target'));
  bossCard.appendChild(bHead);

  const bList = el('div', 'boss-steps');
  for (const s of GUIDE_DATA.rotation.bossSteps) {
    const step = el('div', 'rot-step');
    step.appendChild(el('div', 'rot-num', String(s.step)));
    const body = el('div', 'rot-body');
    const row = el('div', 'rot-head');
    const wsCls = s.ws === 'WS2' ? 'tag-ws2' : s.ws === 'WS1' ? 'tag-ws1' : 'tag-both';
    row.append(el('span', `tag ${wsCls}`, s.ws), el('span', 'rot-skill', s.skill));
    body.append(row, el('p', 'rot-detail', s.detail));
    step.appendChild(body);
    bList.appendChild(step);
  }
  bossCard.appendChild(bList);
  panel.appendChild(bossCard);

  // Clear Rotation
  const clearCard = el('div', 'card');
  const cHead = el('div', 'section-heading');
  cHead.style.marginTop = '0';
  cHead.append(el('h2', '', 'Clear-Rotation (Mobs)'), el('span', 'section-meta', '3 Schritte'));
  clearCard.appendChild(cHead);

  const cList = el('div', 'boss-steps');
  for (const s of GUIDE_DATA.rotation.clearSteps) {
    const step = el('div', 'rot-step');
    step.appendChild(el('div', 'rot-num', String(s.step)));
    const body = el('div', 'rot-body');
    body.append(el('span', 'rot-skill', s.skill), el('p', 'rot-detail', s.detail));
    step.appendChild(body);
    cList.appendChild(step);
  }
  clearCard.appendChild(cList);
  panel.appendChild(clearCard);

  // Weapon Set 2 Setup Checklist
  const wHead = el('div', 'section-heading');
  wHead.append(el('h2', '', 'Weapon-Set-2-Setup (Akt 3)'), el('span', 'section-meta', 'Einmalig'));
  panel.appendChild(wHead);

  for (const item of GUIDE_DATA.rotation.weaponSetSetup) {
    panel.appendChild(
      makeCheckCard(item.id, {
        pills: [{ text: 'Setup', cls: 'tag-ws2' }],
        title: item.label,
        desc: item.detail,
      })
    );
  }
}

function renderGems() {
  const panel = document.getElementById('panel-gems');
  panel.innerHTML = '';

  const head = el('div', 'section-heading');
  head.append(el('h2', '', 'Gem- & Support-Umbau'), el('span', 'section-meta', 'Abhaken sobald gesockelt'));
  panel.appendChild(head);

  for (const g of GUIDE_DATA.gems) {
    const wsCls = g.ws === 'WS2' ? 'tag-ws2' : g.ws === 'WS1' ? 'tag-ws1' : 'tag-both';
    const prioMap = {
      critical: { text: 'Sofort fixen', cls: 'tag-critical' },
      high: { text: 'Umbauen', cls: 'tag-high' },
      warn: { text: 'Prüfen', cls: 'tag-warn' },
      ok: { text: 'Passt', cls: 'tag-ok' },
    };
    const prio = prioMap[g.priority] || prioMap.ok;

    const diff = el('div', 'gem-diff');
    diff.appendChild(el('div', 'gem-current', `Aktuell: ${g.current}`));
    const chips = el('div', 'gem-target-list');
    for (const t of g.target) chips.appendChild(el('span', 'gem-chip', t));
    diff.appendChild(chips);
    if (g.alt) diff.appendChild(el('p', 'gem-alt', g.alt));

    if (g.priority === 'ok') {
      const card = el('div', 'card');
      const row = el('div', 'pill-row');
      row.append(el('span', `tag ${wsCls}`, g.ws), el('span', `tag ${prio.cls}`, prio.text));
      card.append(row, el('p', 'check-title', g.skill), el('p', 'check-desc', g.reason), diff);
      panel.appendChild(card);
    } else {
      panel.appendChild(
        makeCheckCard(g.id, {
          pills: [{ text: g.ws, cls: wsCls }, prio],
          title: g.skill,
          desc: g.reason,
          extraNode: diff,
        })
      );
    }
  }
}

function renderGear() {
  const panel = document.getElementById('panel-gear');
  panel.innerHTML = '';

  const seg = el('div', 'segmented');
  seg.setAttribute('role', 'tablist');
  seg.setAttribute('aria-label', 'Budget-Stufe wählen');
  for (const t of GUIDE_DATA.gearTiers) {
    const btn = el('button', `seg-btn${state.selectedBudget === t.id ? ' active' : ''}`, t.label);
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', state.selectedBudget === t.id ? 'true' : 'false');
    btn.addEventListener('click', () => {
      state.selectedBudget = t.id;
      renderGear();
      scheduleSync();
    });
    seg.appendChild(btn);
  }
  panel.appendChild(seg);

  const tier = GUIDE_DATA.gearTiers.find((t) => t.id === state.selectedBudget) || GUIDE_DATA.gearTiers[0];
  const head = el('div', 'section-heading');
  head.append(el('h2', '', tier.label), el('span', 'section-meta', tier.subtitle));
  panel.appendChild(head);

  for (const item of tier.items) {
    panel.appendChild(
      makeCheckCard(item.id, {
        pills: [{ text: item.slot, cls: 'tag-gold' }],
        title: item.title,
        desc: item.detail,
      })
    );
  }

  const tip = el('div', 'card card-chaos');
  tip.append(
    el('h3', '', '💡 Tipp für den Schadensvergleich im Spiel'),
    el('p', '', 'Vergleiche bei neuen Stäben immer den Chaos-Schaden-über-Zeit-DPS in den erweiterten Skill-Details von Essence Drain & Soulrend – der vordere Tooltip zeigt nur den kleinen Initial-Treffer!')
  );
  panel.appendChild(tip);
}

async function copyText(text, btn) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
  }
  if (ok) {
    showToast('Kopiert! In PoE2 einfügen.');
    if (btn) {
      const orig = btn.textContent;
      btn.textContent = '✓ Kopiert!';
      btn.classList.add('copied');
      setTimeout(() => {
        btn.textContent = orig;
        btn.classList.remove('copied');
      }, 1600);
    }
  } else {
    showToast('Kopieren fehlgeschlagen – bitte manuell markieren.');
  }
}

function renderRegex() {
  const panel = document.getElementById('panel-regex');
  panel.innerHTML = '';

  const info = el('div', 'card card-chaos');
  info.append(
    el('h3', '', '📋 Anwendung im deutschen Client (englische Item-Namen)'),
    el('p', '', 'Immer inklusive der äußeren Anführungszeichen "..." ins Händler- oder Stash-Suchfeld einfügen. Alle Strings sind gegen die offiziellen deutschen Mod-Texte (poe2db.tw/de) getestet.')
  );
  panel.appendChild(info);

  for (const r of GUIDE_DATA.regexes) {
    const card = el('div', 'regex-card');
    const pills = el('div', 'pill-row');
    for (const t of r.tags) pills.appendChild(el('span', 'tag tag-gold', t));

    const head = el('div', 'regex-head');
    const hBody = el('div', '');
    hBody.append(pills, el('h3', 'regex-title', r.title), el('p', 'regex-desc', r.desc));
    head.appendChild(hBody);

    const code = el('code', 'regex-code', r.pattern);
    const btn = el('button', 'btn-copy', '📋 Regex kopieren');
    btn.type = 'button';
    btn.addEventListener('click', () => copyText(r.pattern, btn));

    card.append(head, code, btn);
    panel.appendChild(card);
  }
}

function renderAll() {
  if (!GUIDE_DATA) return;
  renderHeader();
  renderAudit();
  renderRotation();
  renderGems();
  renderGear();
  renderRegex();
  const notesEl = document.getElementById('notes-input');
  if (notesEl && document.activeElement !== notesEl) notesEl.value = state.notes;
  const keyEl = document.getElementById('sync-key-input');
  if (keyEl && document.activeElement !== keyEl) keyEl.value = state.syncKey;
}

function switchTab(tabId) {
  state.activeTab = tabId;
  for (const btn of document.querySelectorAll('.nav-btn')) {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  }
  for (const panel of document.querySelectorAll('.tab-panel')) {
    const active = panel.dataset.panel === tabId;
    panel.classList.toggle('active', active);
    panel.hidden = !active;
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

/* ---------- PoB2 Client-Side Decoder & Auto-Check ---------- */
export async function decodePoBCode(rawCode) {
  const cleaned = rawCode.trim().replace(/\s+/g, '');
  if (!cleaned) throw new Error('Bitte einen PoB2-Export-Code einfügen.');
  let b64 = cleaned.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  const binStr = atob(b64);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return await new Response(stream).text();
}

function analyzePoBXml(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Der Code konnte nicht als gültiges PoB2-XML gelesen werden.');
  }
  const build = doc.querySelector('Build');
  if (!build) throw new Error('Kein <Build>-Bereich im PoB2-Code gefunden.');

  const stats = {};
  for (const ps of build.querySelectorAll('PlayerStat')) {
    stats[ps.getAttribute('stat')] = Number(ps.getAttribute('value') || 0);
  }

  const itemsMap = {};
  for (const it of doc.querySelectorAll('Items > Item')) {
    itemsMap[it.getAttribute('id')] = (it.textContent || '').trim();
  }
  const slots = {};
  for (const s of doc.querySelectorAll('Items > ItemSet > Slot')) {
    const iid = s.getAttribute('itemId');
    if (iid && iid !== '0' && itemsMap[iid]) {
      slots[s.getAttribute('name')] = itemsMap[iid];
    }
  }

  const skills = [];
  for (const sk of doc.querySelectorAll('SkillSet > Skill')) {
    if (sk.getAttribute('enabled') === 'false') continue;
    const gems = [];
    for (const g of sk.querySelectorAll('Gem')) {
      if (g.getAttribute('enabled') === 'false') continue;
      gems.push(g.getAttribute('nameSpec') || '');
    }
    if (gems.length) skills.push({ slot: sk.getAttribute('slot') || '', gems });
  }

  const findSkill = (name) => skills.find((s) => s.gems[0] === name);
  const weapon1 = slots['Weapon 1'] || '';
  const weapon1Swap = slots['Weapon 1 Swap'] || '';
  const weapon2Swap = slots['Weapon 2 Swap'] || '';
  const ring1 = slots['Ring 1'] || '';
  const ring2 = slots['Ring 2'] || '';

  const snapshot = {
    name: 'Kerpola',
    level: Number(build.getAttribute('level') || 0),
    className: build.getAttribute('className') || 'Witch',
    ascendancy: build.getAttribute('ascendClassName') || 'Lich',
    combinedDps: Math.round(stats.CombinedDPS || stats.TotalDotDPS || 0),
    life: Math.round(stats.Life || 0),
    es: Math.round(stats.EnergyShield || 0),
    mana: Math.round(stats.Mana || 0),
    spirit: Math.round(stats.Spirit || 0),
    spiritFree: Math.round(stats.SpiritUnreserved || 0),
    res: {
      fire: Math.round(stats.FireResist || 0),
      cold: Math.round(stats.ColdResist || 0),
      lightning: Math.round(stats.LightningResist || 0),
      chaos: Math.round(stats.ChaosResist || 0),
    },
  };

  const hasMings = /Ming's Heart/i.test(ring1) || /Ming's Heart/i.test(ring2);
  const hasStaffDmgMod = /to Level of all (Chaos )?Spell Skills|more Spell Damage|increased Spell Damage/i.test(weapon1);
  const hasStaffSockets = /Sockets:\s*S/i.test(weapon1);
  const hasChiming = /Chiming Staff/i.test(weapon1Swap) || /Chiming Staff/i.test(weapon2Swap);

  const soulrend = findSkill('Soulrend');
  const soulrendSupports = soulrend ? soulrend.gems.length - 1 : 0;
  const despair = findSkill('Despair');
  const despairSupports = despair ? despair.gems.length - 1 : 0;
  const effigy = findSkill('Dark Effigy');
  const effigyNoOverab = Boolean(effigy && !effigy.gems.some((g) => /Overabundance/i.test(g)));
  const effigyWithWither = Boolean(effigy && effigy.gems.some((g) => /Withering Touch/i.test(g)));
  const wither = findSkill('Withering Presence');
  const witherSupports = wither ? wither.gems.length - 1 : 0;
  const resOk = snapshot.res.cold >= 50 && snapshot.res.lightning >= 50 && snapshot.res.fire >= 50;

  const autoChecked = [];
  const stillOpen = [];
  const mark = (ok, ids, okMsg, openMsg) => {
    if (ok) {
      for (const id of ids) {
        state.checked[id] = true;
        autoChecked.push(id);
      }
      if (okMsg) summary.ok.push(okMsg);
    } else if (openMsg) {
      stillOpen.push(openMsg);
    }
  };
  const summary = { ok: [], open: stillOpen, autoChecked };

  mark(!hasMings, ['audit-mings', 'gear-0-mings', 'ver-mings'], "Ming's Heart abgelegt", "Ming's Heart ist noch angelegt");
  mark(hasStaffDmgMod, ['audit-staff', 'gear-small-staff'], 'Stab hat Schadens-/Level-Mods', 'Rending Staff hat noch keine Schadens-/Level-Mods');
  mark(hasStaffSockets, ['gear-0-runes'], 'Stab hat Sockel/Runen', 'Stab hat noch keine Sockel/Runen');
  mark(soulrendSupports >= 3 && despairSupports >= 1, ['audit-soulrend', 'ver-supports'], 'Soulrend & Despair haben Supports', `Supports fehlen (Soulrend: ${soulrendSupports}/3, Despair: ${despairSupports})`);
  mark(soulrendSupports >= 3, ['gem-soulrend']);
  mark(despairSupports >= 2, ['gem-despair']);
  mark(effigyNoOverab && effigyWithWither, ['gem-effigy'], 'Dark Effigy optimiert (ohne Overabundance + Withering Touch)', 'Dark Effigy: Overabundance raus / Withering Touch rein');
  mark(witherSupports >= 1, ['gem-wither'], 'Withering Presence hat Support');
  mark(hasChiming, ['gear-small-chiming'], 'Chiming Staff in Weapon Set 2 erkannt', 'Weapon Set 2: noch kein Chiming Staff');
  mark(resOk, ['audit-resis'], 'Elementarwiderstände ≥ 50 %', `Resis noch niedrig (F ${snapshot.res.fire}% / C ${snapshot.res.cold}% / L ${snapshot.res.lightning}%)`);

  return { snapshot, summary };
}

function wireEvents() {
  for (const btn of document.querySelectorAll('.nav-btn')) {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  }

  const pobDialog = document.getElementById('modal-pob');
  const syncDialog = document.getElementById('modal-sync');

  document.getElementById('btn-open-pob').addEventListener('click', () => pobDialog.showModal());
  document.getElementById('btn-open-sync').addEventListener('click', () => syncDialog.showModal());

  for (const d of [pobDialog, syncDialog]) {
    d.addEventListener('click', (e) => {
      if (e.target === d) d.close();
    });
  }

  document.getElementById('btn-run-pob').addEventListener('click', async () => {
    const input = document.getElementById('pob-input').value;
    const out = document.getElementById('pob-result');
    out.hidden = false;
    out.classList.remove('err');
    out.textContent = 'Entschlüssele PoB2-Code…';

    try {
      const prev = state.snapshot || GUIDE_DATA.initialSnapshot;
      const xml = await decodePoBCode(input);
      const { snapshot, summary } = analyzePoBXml(xml);
      state.snapshot = snapshot;
      renderAll();
      await pushToSupabase();

      const dpsDiff = snapshot.combinedDps - (prev.combinedDps || 0);
      const hpDiff = snapshot.life - (prev.life || 0);
      const esDiff = snapshot.es - (prev.es || 0);
      const sign = (n) => (n >= 0 ? `+${n}` : `${n}`);

      out.innerHTML = '';
      out.appendChild(
        el(
          'strong',
          '',
          `✅ Abgeglichen! Lvl ${snapshot.level} · DPS ${snapshot.combinedDps.toLocaleString('de-DE')} (${sign(dpsDiff)}) · HP ${snapshot.life} (${sign(hpDiff)}) · ES ${snapshot.es} (${sign(esDiff)})`
        )
      );
      const ul = el('ul');
      for (const m of summary.ok) ul.appendChild(el('li', '', `✓ ${m}`));
      for (const m of summary.open) ul.appendChild(el('li', '', `○ Offen: ${m}`));
      out.appendChild(ul);
      showToast('Char-Stand aktualisiert & synced!');
    } catch (err) {
      out.classList.add('err');
      out.textContent = `Fehler: ${err.message || err}`;
    }
  });

  document.getElementById('btn-apply-sync-key').addEventListener('click', async () => {
    const val = document.getElementById('sync-key-input').value.trim();
    if (val.length < 6 || val.length > 64) {
      showToast('Sync-Code muss 6–64 Zeichen lang sein.');
      return;
    }
    state.syncKey = val;
    const url = new URL(window.location.href);
    url.searchParams.set('sync', val);
    window.history.replaceState({}, '', url.toString());
    loadLocal();
    renderAll();
    await pullFromSupabase();
    showToast(`Sync-Code „${val}“ geladen.`);
  });

  document.getElementById('btn-copy-sync-link').addEventListener('click', () => {
    const url = new URL(window.location.href);
    url.searchParams.set('sync', state.syncKey);
    copyText(url.toString());
  });

  document.getElementById('btn-force-sync').addEventListener('click', async () => {
    await pushToSupabase();
    showToast('Synchronisiert!');
  });

  document.getElementById('notes-input').addEventListener('input', (e) => {
    state.notes = e.target.value;
    scheduleSync();
  });
}

async function init() {
  try {
    const res = await fetch('data/kerpola.json', { cache: 'no-store' });
    GUIDE_DATA = await res.json();
  } catch (err) {
    console.error('Failed to load kerpola.json', err);
    document.getElementById('app-main').textContent = 'Fehler beim Laden von data/kerpola.json.';
    return;
  }

  state.syncKey = readSyncKeyFromUrl() || GUIDE_DATA.meta.defaultSyncKey || 'kerpola-act3';
  loadLocal();
  renderAll();
  wireEvents();
  await pullFromSupabase();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  init();
}

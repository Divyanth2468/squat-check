'use strict';

const $ = (id) => document.getElementById(id);
const state = { jobId: null, measurements: null, result: null, skillText: '', activeRep: 1, openFinding: null };

// ------------------------------------------------------------------ upload

fetch('/api/requirements').then((r) => r.json()).then((req) => {
  $('req-formats').textContent = `${req.formats.map((f) => f.toUpperCase()).join(', ')} · up to ${req.max_size_mb} MB · up to ${req.max_duration_seconds} seconds (one set).`;
  $('req-recording').innerHTML = req.recording.map((r) => `<li>${esc(r)}</li>`).join('');
});

const dropzone = $('dropzone');
const fileInput = $('file');
$('browse').addEventListener('click', () => fileInput.click());
dropzone.addEventListener('click', (e) => { if (e.target.tagName !== 'BUTTON') fileInput.click(); });
dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('active'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('active'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault(); dropzone.classList.remove('active');
  if (e.dataTransfer.files.length) { fileInput.files = e.dataTransfer.files; fileChosen(); }
});
fileInput.addEventListener('change', fileChosen);

fetch('/api/samples').then((r) => r.json()).then((list) => {
  if (!list.length) return;
  $('samples').hidden = false;
  for (const s of list) {
    const b = document.createElement('button');
    b.textContent = `${s.name} (${s.size_mb} MB)`;
    b.addEventListener('click', async () => {
      b.disabled = true;
      const blob = await (await fetch(s.url)).blob();
      const dt = new DataTransfer();
      dt.items.add(new File([blob], s.name, { type: blob.type || 'video/mp4' }));
      fileInput.files = dt.files;
      fileChosen();
      b.disabled = false;
      $('analyse').click();
    });
    $('samples').appendChild(b);
  }
});

function fileChosen() {
  const f = fileInput.files[0];
  $('file-name').textContent = f ? `${f.name} · ${(f.size / 1048576).toFixed(1)} MB` : '';
  $('analyse').disabled = !f;
}

$('analyse').addEventListener('click', () => {
  const f = fileInput.files[0];
  if (!f) return;
  showError(null);
  $('results').hidden = true;
  $('progress').hidden = false;
  $('analyse').disabled = true;
  setStage('uploading', 0, 'Uploading…');
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/upload');
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) setStage('uploading', e.loaded / e.total * 0.1, `Uploading… ${Math.round(e.loaded / e.total * 100)}%`); };
  xhr.onload = () => {
    let data = {};
    try { data = JSON.parse(xhr.responseText); } catch (_) { /* server error page */ }
    if (xhr.status >= 200 && xhr.status < 300) { state.jobId = data.job_id; poll(); }
    else { showError(data.detail || `Upload failed (HTTP ${xhr.status}).`); $('analyse').disabled = false; }
  };
  xhr.onerror = () => { showError('Upload failed: network error.'); $('analyse').disabled = false; };
  const body = new FormData();
  body.append('file', f);
  xhr.send(body);
});

async function poll() {
  let job;
  try { job = await (await fetch(`/api/jobs/${state.jobId}`)).json(); }
  catch (_) { showError('Lost contact with the server while processing.'); return; }
  if (job.stage === 'error') { showError(job.error || job.message); setStage('error', 0, ''); $('analyse').disabled = false; return; }
  setStage(job.stage, job.progress, job.message);
  if (job.stage === 'done') { await loadResult(); $('analyse').disabled = false; return; }
  setTimeout(poll, 700);
}

function setStage(stage, progress, message) {
  const order = ['uploading', 'transcoding', 'tracking', 'assessing', 'done'];
  const idx = order.indexOf(stage === 'queued' ? 'transcoding' : stage);
  document.querySelectorAll('.stages li').forEach((li) => {
    const i = order.indexOf(li.dataset.stage);
    li.classList.toggle('active', i === idx);
    li.classList.toggle('done', i < idx || stage === 'done');
  });
  $('bar').value = stage === 'done' ? 1 : progress;
  $('progress-message').textContent = message;
}

function showError(message) {
  $('error').hidden = !message;
  $('error').textContent = message || '';
}

// ------------------------------------------------------------------ results

async function loadResult() {
  const id = state.jobId;
  const [m, r, s] = await Promise.all([
    fetch(`/api/jobs/${id}/measurements`).then((x) => x.json()),
    fetch(`/api/jobs/${id}/result`).then((x) => x.json()),
    state.skillText ? Promise.resolve({ text: state.skillText }) : fetch('/api/skill').then((x) => x.json()),
  ]);
  state.measurements = m; state.result = r; state.skillText = s.text;
  $('skill-text').value = s.text;
  $('measurements-link').href = `/api/jobs/${id}/measurements`;
  $('result-link').href = `/api/jobs/${id}/result`;
  $('results').hidden = false;
  $('video').src = `/api/jobs/${id}/video`;
  state.activeRep = r.reps.length ? r.reps[0].index : null;
  renderResult();
  $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderResult() {
  const r = state.result;
  $('headline').textContent = r.summary.headline;
  $('summary-text').textContent = r.summary.text || '';
  $('summary-source').textContent = r.summary.source === 'gemini' ? 'Gemini (grounded in the findings below)' : 'template text' + (r.summary.llm_error ? ' (Gemini unavailable)' : '');
  $('priorities').innerHTML = (r.summary.priorities || []).map((p, i) =>
    `<div class="priority"><strong>${i + 1}. ${esc(ruleTitle(p.rule_id))}</strong> <span class="chip">ref p${p.page}</span><br>${esc(p.advice)}</div>`).join('');
  $('warnings').innerHTML = (r.warnings || []).map((w) => `<div class="warning">${esc(w)}</div>`).join('');
  $('tracking-note').textContent = `Side tracked: ${r.side || 'none'} · bar: ${({ plate_tracker: 'plate detected and followed', wrist_estimate: 'estimated from the wrist', none: 'not found' })[r.bar_method] || r.bar_method}`;
  $('assumptions').innerHTML = (r.assumptions || []).map((a) =>
    `<li><code>${esc(a.rule_id)}.${esc(a.parameter)}</code> = ${esc(JSON.stringify(a.value))}${a.note ? ` <span class="muted">— ${esc(a.note)}</span>` : ''}</li>`).join('');

  $('rep-buttons').innerHTML = r.reps.map((rep) =>
    `<button data-t="${rep.bottom_t}">Rep ${rep.index} bottom · ${rep.bottom_t.toFixed(1)} s</button>`).join('');
  $('rep-buttons').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => seek(+b.dataset.t)));

  $('rep-tabs').innerHTML = r.reps.map((rep) => {
    const c = r.summary.per_rep.find((p) => p.rep === rep.index) || {};
    return `<button data-rep="${rep.index}" class="${rep.index === state.activeRep ? 'active' : ''}">Rep ${rep.index} <span class="muted">· ${c.meets || 0} met · ${c.does_not_meet || 0} not met · ${c.cannot_assess || 0} unassessed</span></button>`;
  }).join('') || '<p class="muted">No repetition was assessed.</p>';
  $('rep-tabs').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { state.activeRep = +b.dataset.rep; state.openFinding = null; renderResult(); }));

  const own = r.findings.filter((f) => f.rep === state.activeRep);
  $('findings').innerHTML = own.map(findingHtml).join('');
  $('findings').querySelectorAll('.finding').forEach((el) => el.addEventListener('click', () => {
    state.openFinding = state.openFinding === el.dataset.key ? null : el.dataset.key;
    $('findings').querySelectorAll('.finding').forEach((x) => x.classList.toggle('open', x.dataset.key === state.openFinding));
    if (el.dataset.t !== '') seek(+el.dataset.t);
  }));
  $('not-assessable').innerHTML = r.findings.filter((f) => f.rep === null).map((f) =>
    `<div class="finding" data-key="na-${f.rule_id}" data-t=""><div class="finding-head"><span class="finding-title">${esc(f.title)}</span>${pages(f)}<span class="badge cannot_assess">Cannot assess</span></div><div class="finding-body"><p>${esc(f.feedback)}</p></div></div>`).join('');
  $('not-assessable').querySelectorAll('.finding').forEach((el) => el.addEventListener('click', () => el.classList.toggle('open')));
}

function findingHtml(f) {
  const key = `${f.rep}-${f.rule_id}`;
  const label = { meets: 'Meets', does_not_meet: 'Not met', cannot_assess: 'Cannot assess' }[f.result];
  const m = f.measurement;
  const measure = m ? `<span class="chip measure">${fmt(m.value)} ${esc(m.unit || '')}</span><span class="chip ${m.basis}">${m.basis}</span>` : '';
  const time = f.t != null ? `<span class="chip">${f.t.toFixed(2)} s</span>` : '';
  const quotes = (f.sources || []).map((s) => `<p class="quote">p${s.page}: “${esc(s.quote)}”</p>`).join('');
  return `<div class="finding ${state.openFinding === key ? 'open' : ''}" data-key="${key}" data-t="${f.t != null ? f.t : ''}">
    <div class="finding-head"><span class="finding-title">${esc(f.title)}</span>${time}${measure}${pages(f)}<span class="badge ${f.result}">${label}</span></div>
    <div class="finding-body">
      <p>${esc(f.feedback)}</p>
      <p class="muted">${esc(f.explanation)}${f.uncertainty ? ` Uncertainty: ${esc(f.uncertainty)}.` : ''}</p>
      ${quotes}
    </div></div>`;
}

const pages = (f) => `<span class="chip">ref p${f.pages.join(', p')}</span>`;
const ruleTitle = (id) => { const f = (state.result?.findings || []).find((x) => x.rule_id === id); return f ? f.title : id; };
const fmt = (v) => Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function seek(t) {
  const v = $('video');
  v.pause();
  v.currentTime = t;
  v.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ------------------------------------------------------------------ skill editing

$('reassess').addEventListener('click', async () => {
  $('skill-status').textContent = 'Re-assessing…';
  const res = await fetch(`/api/jobs/${state.jobId}/reassess`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ skill_text: $('skill-text').value }),
  });
  const data = await res.json();
  if (!res.ok) { $('skill-status').textContent = data.detail || 'The skill could not be applied.'; return; }
  state.result = data; state.skillText = $('skill-text').value;
  $('skill-status').textContent = 'Re-assessed with the edited skill (tracking reused).';
  renderResult();
});
$('reset-skill').addEventListener('click', async () => {
  const s = await (await fetch('/api/skill')).json();
  $('skill-text').value = s.text;
  $('skill-status').textContent = 'Saved skill restored; click re-assess to apply it.';
});

// ------------------------------------------------------------------ overlay

const video = $('video');
const canvas = $('overlay');
const ctx = canvas.getContext('2d');
const BONES = [['ear', 'shoulder'], ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle'], ['ankle', 'heel'], ['heel', 'toe'], ['ankle', 'toe'], ['ear', 'nose']];

function resizeCanvas() {
  canvas.width = video.clientWidth;
  canvas.height = video.clientHeight;
}
window.addEventListener('resize', resizeCanvas);
video.addEventListener('loadedmetadata', resizeCanvas);

function drawOverlay() {
  requestAnimationFrame(drawOverlay);
  const m = state.measurements;
  if (!m || !video.videoWidth || $('results').hidden) return;
  if (canvas.width !== video.clientWidth || canvas.height !== video.clientHeight) resizeCanvas();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const n = m.video.frame_count;
  const i = Math.min(n - 1, Math.max(0, Math.round(video.currentTime * m.video.fps)));
  const sx = canvas.width / m.video.width, sy = canvas.height / m.video.height;
  const P = (p) => [p[0] * sx, p[1] * sy];
  const lm = m.landmarks || {};
  const at = (name) => (lm[name] ? lm[name][i] : null);

  if ($('show-midfoot').checked && at('heel') && at('toe')) {
    const [hx] = P(at('heel')), [tx] = P(at('toe'));
    const mx = (hx + tx) / 2;
    ctx.strokeStyle = 'rgba(255,80,255,.9)'; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(mx, 0); ctx.lineTo(mx, canvas.height); ctx.stroke(); ctx.setLineDash([]);
  }
  if ($('show-bar').checked && m.bar && m.bar.points.length) {
    const pts = m.bar.points;
    ctx.lineWidth = 2.5;
    for (let k = Math.max(1, i - 90); k <= i; k++) {
      const a = pts[k - 1], b = pts[k];
      if (!a || !b) continue;
      ctx.strokeStyle = b[2] === 'observed' ? 'rgba(255,230,0,.9)' : 'rgba(255,140,0,.9)';
      ctx.beginPath(); ctx.moveTo(...P(a)); ctx.lineTo(...P(b)); ctx.stroke();
    }
    const bp = pts[i];
    if (bp) {
      const [x, y] = P(bp);
      ctx.strokeStyle = bp[2] === 'observed' ? '#ffe600' : '#ff8c00'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, Math.max(6, (m.bar.plate_radius_px || 0) * sx), 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fillStyle = ctx.strokeStyle; ctx.fill();
    }
  }
  if ($('show-skeleton').checked) {
    ctx.lineWidth = 2.5;
    for (const [a, b] of BONES) {
      const pa = at(a), pb = at(b);
      if (!pa || !pb) continue;
      ctx.strokeStyle = (pa[2] >= 0.7 && pb[2] >= 0.7) ? 'rgba(25,210,107,.95)' : 'rgba(255,176,32,.95)';
      ctx.beginPath(); ctx.moveTo(...P(pa)); ctx.lineTo(...P(pb)); ctx.stroke();
    }
    for (const name of Object.keys(lm)) {
      const p = at(name);
      if (!p) continue;
      const [x, y] = P(p);
      ctx.fillStyle = p[2] >= 0.7 ? '#19d26b' : '#ffb020';
      ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill();
    }
  }
  if ($('show-angle').checked && at('shoulder') && at('hip')) {
    const [sx1, sy1] = P(at('shoulder')), [hx, hy] = P(at('hip'));
    const angle = Math.atan2(Math.abs(hy - sy1), Math.abs(sx1 - hx)) * 180 / Math.PI;
    ctx.font = '13px system-ui, sans-serif'; ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 3;
    const text = `back ${angle.toFixed(0)}°`;
    ctx.strokeText(text, hx + 10, hy - 10); ctx.fillText(text, hx + 10, hy - 10);
  }
  const rep = (m.reps || []).find((r) => i >= r.start_frame && i <= r.end_frame);
  ctx.font = '13px system-ui, sans-serif'; ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 3;
  const label = `${video.currentTime.toFixed(2)} s · frame ${i}` + (rep ? ` · rep ${rep.index}${Math.abs(i - rep.bottom_frame) <= 1 ? ' bottom' : ''}` : '');
  ctx.strokeText(label, 8, 18); ctx.fillText(label, 8, 18);
}
requestAnimationFrame(drawOverlay);

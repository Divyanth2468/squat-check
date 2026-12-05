'use strict';

const $ = (id) => document.getElementById(id);
const state = { jobId: null, measurements: null, result: null, skillText: '', activeRep: null, openFinding: null, stopAt: null };
const LABEL = { meets: 'Good', does_not_meet: 'Needs work', cannot_assess: "Can't tell" };
const STAGE_TITLE = {
  uploading: 'Uploading your video', queued: 'Waiting for the worker', transcoding: 'Converting the video',
  tracking: 'Tracking the body and the bar', assessing: 'Checking each rep against the rules', done: 'Done',
};

// ------------------------------------------------------------------ upload

fetch('/api/requirements').then((r) => r.json()).then((req) => {
  $('req-formats').textContent = `${req.formats.map((f) => f.toUpperCase()).join(', ')} · up to ${req.max_size_mb} MB · up to ${req.max_duration_seconds} s`;
  $('req-recording').innerHTML = req.recording.map((r) => `<li>${esc(r)}</li>`).join('');
});

fetch('/api/samples').then((r) => r.json()).then((list) => {
  if (!list.length) return;
  $('samples').hidden = false;
  for (const s of list) {
    const b = document.createElement('button');
    b.textContent = s.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ');
    b.title = `${s.name} · ${s.size_mb} MB`;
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

const dropzone = $('dropzone');
const fileInput = $('file');
$('browse').addEventListener('click', (e) => { e.stopPropagation(); fileInput.click(); });
dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('active'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('active'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault(); dropzone.classList.remove('active');
  if (e.dataTransfer.files.length) { fileInput.files = e.dataTransfer.files; fileChosen(); }
});
fileInput.addEventListener('change', fileChosen);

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
  $('new-video').hidden = true;
  $('progress').hidden = false;
  $('progress').classList.remove('finished');
  $('analyse').disabled = true;
  setStage('uploading', 0, 'Sending the file to the server…');
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/upload');
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) setStage('uploading', e.loaded / e.total * 0.1, `${Math.round(e.loaded / e.total * 100)} % sent`); };
  xhr.onload = () => {
    let data = {};
    try { data = JSON.parse(xhr.responseText); } catch (_) { /* non-JSON error page */ }
    if (xhr.status >= 200 && xhr.status < 300) { state.jobId = data.job_id; poll(); }
    else { showError(data.detail || `Upload failed (HTTP ${xhr.status}).`); $('progress').hidden = true; $('analyse').disabled = false; }
  };
  xhr.onerror = () => { showError('Upload failed: network error.'); $('progress').hidden = true; $('analyse').disabled = false; };
  const body = new FormData();
  body.append('file', f);
  xhr.send(body);
});

async function poll() {
  let job;
  try { job = await (await fetch(`/api/jobs/${state.jobId}`)).json(); }
  catch (_) { showError('Lost contact with the server while processing.'); $('analyse').disabled = false; return; }
  if (job.stage === 'error') { showError(job.error || job.message); $('progress').hidden = true; $('analyse').disabled = false; return; }
  setStage(job.stage, job.progress, job.message);
  if (job.stage === 'done') { $('progress').classList.add('finished'); await loadResult(); $('analyse').disabled = false; return; }
  setTimeout(poll, 700);
}

function setStage(stage, progress, message) {
  const order = ['uploading', 'transcoding', 'tracking', 'assessing', 'done'];
  const idx = order.indexOf(stage === 'queued' ? 'transcoding' : stage);
  document.querySelectorAll('.stages li').forEach((li) => {
    const i = order.indexOf(li.dataset.stage);
    li.classList.toggle('active', i === idx && stage !== 'done');
    li.classList.toggle('done', i < idx || stage === 'done');
  });
  $('bar').value = stage === 'done' ? 1 : progress;
  $('progress-title').textContent = STAGE_TITLE[stage] || stage;
  $('progress-message').textContent = message;
}

function showError(message) {
  $('error').hidden = !message;
  $('error').textContent = message || '';
}

$('new-video').addEventListener('click', () => {
  $('results').hidden = true;
  $('new-video').hidden = true;
  $('progress').hidden = true;
  fileInput.value = '';
  fileChosen();
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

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
  $('new-video').hidden = false;
  $('video').src = `/api/jobs/${id}/video`;
  state.activeRep = r.reps.length ? r.reps[0].index : null;
  state.openFinding = null;
  renderResult();
  $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderResult() {
  const r = state.result;
  $('headline').textContent = r.summary.headline;
  $('summary-text').textContent = r.summary.text || '';
  $('summary-source').textContent = r.summary.source === 'gemini' ? 'Gemini, from the findings below' : 'template text' + (r.summary.llm_error ? ' (Gemini was unavailable)' : '');
  $('priorities').innerHTML = (r.summary.priorities || []).length
    ? '<div class="muted small" style="margin-top:.4rem">Fix first</div>' + r.summary.priorities.map((p, i) => {
        const f = r.findings.find((x) => x.rule_id === p.rule_id && x.result === 'does_not_meet');
        return `<div class="priority"><span class="pri-title">${i + 1}. ${esc(ruleTitle(p.rule_id))}</span> <span class="chip">ref p${p.page}</span>${f && f.t != null ? `<button data-t="${f.t}" data-rep="${f.rep}">Show me ▶</button>` : ''}<br>${esc(p.advice)}</div>`;
      }).join('')
    : '';
  $('priorities').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { selectRep(+b.dataset.rep); seek(+b.dataset.t); }));
  $('warnings').innerHTML = (r.warnings || []).filter((w) => !/^Plate observed in \d+ of \d+ frames\.$/.test(w)).map((w) => `<div class="warning">${esc(w)}</div>`).join('');
  $('tracking-note').textContent = `Side tracked: ${r.side || 'none'} · bar: ${({ plate_tracker: 'plate detected and followed', wrist_estimate: 'estimated from the wrist (no dark plate found)', none: 'not found' })[r.bar_method] || r.bar_method}` + (r.warnings || []).filter((w) => /^Plate observed/.test(w)).map((w) => ` · ${w}`).join('');
  $('assumptions').innerHTML = (r.assumptions || []).map((a) =>
    `<li><code>${esc(a.rule_id)}.${esc(a.parameter)}</code> = ${esc(JSON.stringify(a.value))}${a.note ? ` <span class="muted">— ${esc(a.note)}</span>` : ''}</li>`).join('');

  $('rep-cards').innerHTML = r.reps.length ? r.reps.map((rep) => {
    const c = r.summary.per_rep.find((p) => p.rep === rep.index) || {};
    return `<div class="rep-card ${rep.index === state.activeRep ? 'active' : ''}" data-rep="${rep.index}">
      <div><strong>Rep ${rep.index}</strong> <span class="muted small">${rep.start_t.toFixed(1)}–${rep.end_t.toFixed(1)} s</span></div>
      <div class="counts"><span class="pill ok">${c.meets || 0} good</span><span class="pill bad">${c.does_not_meet || 0} to fix</span><span class="pill unk">${c.cannot_assess || 0} ?</span></div></div>`;
  }).join('') : '<div class="empty">No repetition could be checked.</div>';
  $('rep-cards').querySelectorAll('.rep-card').forEach((el) => el.addEventListener('click', () => { selectRep(+el.dataset.rep); const rep = r.reps.find((x) => x.index === +el.dataset.rep); seek(rep.bottom_t); }));

  $('rep-tabs').innerHTML = r.reps.map((rep) => `<button data-rep="${rep.index}" class="${rep.index === state.activeRep ? 'active' : ''}">Rep ${rep.index}</button>`).join('');
  $('rep-tabs').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => selectRep(+b.dataset.rep)));
  $('active-rep-label').textContent = state.activeRep ? `rep ${state.activeRep}` : 'this video';

  $('rep-controls').innerHTML = r.reps.map((rep) =>
    `<button data-start="${rep.start_t}" data-end="${rep.end_t}">▶ Play rep ${rep.index}</button><button data-t="${rep.bottom_t}">Bottom ${rep.index}</button>`).join('');
  $('rep-controls').querySelectorAll('button[data-start]').forEach((b) => b.addEventListener('click', () => playRange(+b.dataset.start, +b.dataset.end)));
  $('rep-controls').querySelectorAll('button[data-t]').forEach((b) => b.addEventListener('click', () => seek(+b.dataset.t)));
  renderTimeline();
  renderFindings();
}

function selectRep(index) {
  state.activeRep = index;
  state.openFinding = null;
  renderResult();
}

function renderFindings() {
  const r = state.result;
  const own = r.findings.filter((f) => f.rep === state.activeRep);
  const groups = [
    ['does_not_meet', 'Needs work', own.filter((f) => f.result === 'does_not_meet')],
    ['cannot_assess', "Can't tell from this video", own.filter((f) => f.result === 'cannot_assess')],
    ['meets', 'Looks good', own.filter((f) => f.result === 'meets')],
  ];
  const notSide = r.findings.filter((f) => f.rep === null);
  let html = '';
  if (!own.length && !notSide.length) html = '<div class="empty">Nothing to show.</div>';
  for (const [key, title, items] of groups) {
    if (!items.length && key !== 'cannot_assess') continue;
    html += `<div class="group"><div class="group-title"><span class="badge ${key}">${title}</span><span class="count">${items.length}${key === 'cannot_assess' && notSide.length ? ` + ${notSide.length} not visible from the side` : ''}</span></div>`;
    html += items.map(findingHtml).join('') || (key === 'cannot_assess' && !notSide.length ? '<div class="empty">Everything measurable was settled.</div>' : '');
    if (key === 'cannot_assess' && notSide.length) {
      html += `<details class="small" style="margin:.4rem 0 0 .2rem"><summary class="muted">${notSide.length} rules in the document need a different camera angle or are not visible</summary>` +
        notSide.map((f) => `<div class="finding cannot_assess" data-key="na-${f.rule_id}" data-t=""><div class="finding-head"><span class="finding-title">${esc(f.title)}</span>${pages(f)}</div><p class="finding-sub">${esc(f.feedback)}</p></div>`).join('') + '</details>';
    }
    html += '</div>';
  }
  $('findings').innerHTML = html;
  $('findings').querySelectorAll('.finding').forEach((el) => el.addEventListener('click', (e) => {
    if (e.target.tagName === 'BUTTON' || e.target.tagName === 'SUMMARY') return;
    state.openFinding = state.openFinding === el.dataset.key ? null : el.dataset.key;
    $('findings').querySelectorAll('.finding').forEach((x) => x.classList.toggle('open', x.dataset.key === state.openFinding));
    if (el.dataset.t !== '' && state.openFinding === el.dataset.key) seek(+el.dataset.t);
  }));
  $('findings').querySelectorAll('button[data-t]').forEach((b) => b.addEventListener('click', () => seek(+b.dataset.t)));
}

function findingHtml(f) {
  const key = `${f.rep}-${f.rule_id}`;
  const m = f.measurement;
  const measure = m ? `<span class="chip measure" title="${esc(m.name)}">${fmt(m.value)} ${esc(m.unit || '')}</span><span class="chip ${m.basis}" title="${m.basis === 'observed' ? 'every landmark used was confidently visible' : 'at least one landmark used was low-confidence or a proxy'}">${m.basis}</span>` : '';
  const time = f.t != null ? `<span class="chip">${f.t.toFixed(2)} s</span>` : '';
  const quotes = (f.sources || []).map((s) => `<p class="quote">p${s.page}: “${esc(s.quote)}”</p>`).join('');
  return `<div class="finding ${f.result} ${state.openFinding === key ? 'open' : ''}" data-key="${key}" data-t="${f.t != null ? f.t : ''}">
    <div class="finding-head"><span class="finding-title">${esc(f.title)}</span>${time}${measure}${pages(f)}<span class="badge ${f.result}">${LABEL[f.result]}</span></div>
    <p class="finding-sub">${esc(f.feedback)}</p>
    <div class="finding-body">
      <p><strong>How it was measured.</strong> ${esc(f.explanation)}${f.uncertainty ? ` <strong>Uncertainty:</strong> ${esc(f.uncertainty)}.` : ''}</p>
      <p><strong>From the document</strong></p>${quotes}
      ${f.t != null ? `<div class="row"><button data-t="${f.t}">Show this moment on the video ▶</button></div>` : ''}
    </div></div>`;
}

const pages = (f) => `<span class="chip" title="reference pages">ref p${f.pages.join(', p')}</span>`;
const ruleTitle = (id) => { const f = (state.result?.findings || []).find((x) => x.rule_id === id); return f ? f.title : id; };
const fmt = (v) => Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ------------------------------------------------------------------ video control

const video = $('video');

function seek(t) {
  state.stopAt = null;
  video.pause();
  video.currentTime = t;
  if (window.innerWidth <= 900) video.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function playRange(start, end) {
  video.currentTime = start;
  state.stopAt = end;
  video.play();
}
video.addEventListener('timeupdate', () => {
  if (state.stopAt != null && video.currentTime >= state.stopAt) { video.pause(); state.stopAt = null; }
});

function renderTimeline() {
  const m = state.measurements, r = state.result;
  const tl = $('timeline');
  const dur = m.video.frame_count / m.video.fps;
  tl.innerHTML = r.reps.map((rep) =>
    `<div class="seg ${rep.index === state.activeRep ? 'active' : ''}" style="left:${rep.start_t / dur * 100}%;width:${(rep.end_t - rep.start_t) / dur * 100}%"></div>` +
    `<div class="tick" style="left:${rep.bottom_t / dur * 100}%"></div><span class="lbl" style="left:${rep.start_t / dur * 100}%">rep ${rep.index}</span>`).join('') +
    '<div class="cursor" id="tl-cursor" style="left:0"></div>';
  tl.onclick = (e) => { const rect = tl.getBoundingClientRect(); seek((e.clientX - rect.left) / rect.width * dur); };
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
  $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('reset-skill').addEventListener('click', async () => {
  const s = await (await fetch('/api/skill')).json();
  $('skill-text').value = s.text;
  $('skill-status').textContent = 'Saved skill restored; click re-assess to apply it.';
});

// ------------------------------------------------------------------ overlay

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
  const cursor = $('tl-cursor');
  if (cursor) cursor.style.left = `${video.currentTime / (n / m.video.fps) * 100}%`;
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
  ctx.font = '13px system-ui, sans-serif'; ctx.fillStyle = '#fff'; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 3;
  if ($('show-angle').checked && at('shoulder') && at('hip')) {
    const [sx1, sy1] = P(at('shoulder')), [hx, hy] = P(at('hip'));
    const angle = Math.atan2(Math.abs(hy - sy1), Math.abs(sx1 - hx)) * 180 / Math.PI;
    const text = `back ${angle.toFixed(0)}°`;
    ctx.strokeText(text, hx + 10, hy - 10); ctx.fillText(text, hx + 10, hy - 10);
  }
  const rep = (m.reps || []).find((r) => i >= r.start_frame && i <= r.end_frame);
  const label = `${video.currentTime.toFixed(2)} s` + (rep ? ` · rep ${rep.index}${Math.abs(i - rep.bottom_frame) <= 1 ? ' · bottom' : ''}` : '');
  ctx.strokeText(label, 8, 18); ctx.fillText(label, 8, 18);
}
requestAnimationFrame(drawOverlay);

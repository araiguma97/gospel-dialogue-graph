/* 福音書の対話グラフ
 * データ: data/books.json（書の一覧）, persons.json, places.json, portraits.json（顔画像）, data/<book>.json（場面・発話・本文）
 * 書を足すときは build_site.py の BOOKS とデータを足すだけで、この画面は変えなくてよい。
 */
(() => {
  "use strict";

  const KIND_LABEL = {
    speech: "", among: "互いに", prayer: "祈り", reported: "間接話法",
    message: "伝言", exclamation: "独白・叫び",
  };
  const TYPE_LABEL = { individual: "個人", group: "集団", divine: "神" };
  const JESUS = "jesus";

  const S = {
    manifest: null, persons: {}, places: {}, portraits: {}, works: {}, books: {}, // books[id] = {scenes, verses, idx}
    selected: new Set(), view: "jesus", lang: "ja",
    scenes: [], sceneById: {}, edges: new Map(), stats: {}, cy: null,
  };

  const $ = (q, el = document) => el.querySelector(q);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pname = (id) => (S.persons[id] ? S.persons[id].ja : id);
  const pairKey = (a, b) => (a < b ? `${a}~${b}` : `${b}~${a}`);
  const getJSON = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); });

  // ---------- 参照の表記 ----------
  function parseRef(id) { const [b, c, v] = id.split("."); return { b, c: +c, v: +v }; }
  function bookShort(b) { const m = S.manifest.books.find((x) => x.id === b); return m ? m.ja_short : b; }
  function fmtRef(r) {
    const a = parseRef(r.start), z = parseRef(r.end);
    let s = `${bookShort(a.b)} ${a.c}:${a.v}`;
    if (r.start !== r.end) s += a.c === z.c ? `–${z.v}` : `–${z.c}:${z.v}`;
    return s;
  }
  function verseRange(r) {
    const b = S.books[parseRef(r.start).b];
    const i = b.idx[r.start], j = b.idx[r.end];
    return b.order.slice(i, j + 1);
  }

  // ---------- 本文 ----------
  function verseHtml(id, cls = "") {
    const b = S.books[parseRef(id).b], v = b.verses[id], p = parseRef(id);
    const showJa = S.lang !== "en" && v.ja, showEn = S.lang !== "ja" || !v.ja;
    let h = `<div class="v ${cls}"><span class="n">${p.c}:${p.v}</span>`;
    if (showJa) h += `<span class="ja">${esc(v.ja)}</span>`;
    if (showEn) h += `<span class="en">${esc(v.en)}</span>`;
    return h + "</div>";
  }
  function uttHtml(u, focus) {
    const who = `${u.speakers.map(pname).join("、")}${u.addressees.length ? " → " + u.addressees.map(pname).join("、") : ""}`;
    const kind = KIND_LABEL[u.kind] ? `<span class="kind">${KIND_LABEL[u.kind]}</span>` : "";
    return `<div class="utt ${focus ? "focus" : ""}"><div class="who">${esc(who)}${kind}` +
      ` <span class="sub">${fmtRef(u.ref)}</span>${u.note ? ` <span class="sub">※${esc(u.note)}</span>` : ""}</div>` +
      verseRange(u.ref).map((id) => verseHtml(id)).join("") + "</div>";
  }

  // ---------- 集計 ----------
  function rebuild() {
    S.scenes = []; S.sceneById = {}; S.edges = new Map(); S.stats = {};
    const st = (id) => (S.stats[id] ||= { spoke: 0, heard: 0, scenes: new Set() });
    for (const bid of S.selected) {
      for (const sc of S.books[bid].scenes) {
        S.scenes.push(sc); S.sceneById[sc.id] = sc;
        for (const p of sc.participants) st(p).scenes.add(sc.id);
        for (const u of sc.utterances) {
          u.speakers.forEach((p) => st(p).spoke++);
          u.addressees.forEach((p) => { if (!u.speakers.includes(p)) st(p).heard++; });
          for (const a of u.speakers) for (const b of u.addressees) {
            if (a === b) continue;
            const k = pairKey(a, b);
            let e = S.edges.get(k);
            if (!e) S.edges.set(k, (e = { key: k, a: k.split("~")[0], b: k.split("~")[1], count: 0, dir: {}, utts: [], scenes: new Set() }));
            if (!e.utts.includes(u)) { e.utts.push(u); e.count++; }
            e.dir[`${a}>${b}`] = (e.dir[`${a}>${b}`] || 0) + 1;
            e.scenes.add(sc.id);
          }
        }
      }
    }
    S.scenes.sort((x, y) => S.manifest.books.findIndex((b) => b.id === x.book) - S.manifest.books.findIndex((b) => b.id === y.book) || x.seq - y.seq);
  }

  // ---------- グラフ ----------
  function graphElements() {
    let edges = [...S.edges.values()];
    if (S.view === "jesus") edges = edges.filter((e) => e.a === JESUS || e.b === JESUS);
    const ids = new Set([JESUS]);
    edges.forEach((e) => { ids.add(e.a); ids.add(e.b); });
    const nodes = [...ids].filter((id) => S.stats[id]).map((id) => {
      const p = S.persons[id] || { ja: id, type: "individual" }, s = S.stats[id];
      const w = s.spoke + s.heard, img = S.portraits[id] && S.portraits[id].file;
      const size = id === JESUS ? 70 : 18 + Math.sqrt(w) * 5;
      return { data: { id, label: p.ja, type: id === JESUS ? "jesus" : p.type, w,
        size: img ? Math.max(size, 34) : size, ...(img ? { img } : {}),
        jcount: (S.edges.get(pairKey(id, JESUS)) || { count: 0 }).count } };
    });
    const els = edges.map((e) => ({ data: { id: e.key, source: e.a, target: e.b, count: e.count,
      width: 1 + Math.sqrt(e.count) * 1.6 } }));
    return nodes.concat(els);
  }

  function layoutOpts() {
    if (S.view === "jesus") {
      return { name: "concentric", animate: false, minNodeSpacing: 14, startAngle: -Math.PI / 2,
        concentric: (n) => (n.id() === JESUS ? 100 : Math.min(3, Math.floor(Math.log2(n.data("jcount") + 1)))),
        levelWidth: () => 1 };
    }
    return { name: "cose", animate: false, nodeRepulsion: () => 60000, idealEdgeLength: () => 110, nodeOverlap: 40,
      gravity: 0.6, numIter: 1500, randomize: true, componentSpacing: 60 };
  }

  function drawGraph() {
    const css = getComputedStyle(document.documentElement);
    const col = (v) => css.getPropertyValue(v).trim();
    if (S.cy) S.cy.destroy();
    S.cy = cytoscape({
      container: $("#graph"), elements: graphElements(), layout: layoutOpts(),
      wheelSensitivity: 0.3, minZoom: 0.2, maxZoom: 3,
      style: [
        { selector: "node", style: {
          width: "data(size)", height: "data(size)", label: "data(label)",
          "font-size": 12, "text-valign": "bottom", "text-margin-y": 3, color: "#2b2620",
          "text-outline-color": "#faf8f4", "text-outline-width": 2, "border-width": 2, "border-color": "#fff",
          "background-color": col("--individual") } },
        { selector: "node[type='group']", style: { "background-color": col("--group") } },
        { selector: "node[type='divine']", style: { "background-color": col("--divine") } },
        { selector: "node[type='jesus']", style: { "background-color": col("--jesus"), "font-size": 16,
          "font-weight": 700, "text-valign": "center", color: "#fff", "text-outline-width": 0 } },
        // 顔画像のある人物: 円に画像を敷き、縁取りの色で個人・神・イエスの区別を残す
        { selector: "node[img]", style: { "background-image": "data(img)", "background-fit": "cover",
          "background-clip": "node", "border-width": 3, "border-color": col("--individual") } },
        { selector: "node[img][type='divine']", style: { "border-color": col("--divine") } },
        { selector: "node[img][type='jesus']", style: { "border-color": col("--jesus"), "border-width": 4,
          "text-valign": "bottom", color: "#2b2620", "text-outline-width": 2 } },
        { selector: "edge", style: { width: "data(width)", "line-color": "#c9bfb0", "curve-style": "haystack",
          opacity: 0.75 } },
        { selector: ".faded", style: { opacity: 0.12 } },
        { selector: "node.hl", style: { "border-color": col("--accent"), "border-width": 4 } },
        { selector: "edge.hl", style: { "line-color": col("--accent"), opacity: 1, "z-index": 9 } },
      ],
    });
    S.cy.on("tap", "node", (ev) => go(`p=${ev.target.id()}`));
    S.cy.on("tap", "edge", (ev) => go(`e=${ev.target.id()}`));
    S.cy.on("tap", (ev) => { if (ev.target === S.cy) go(""); });
    S.cy.on("mouseover", "node,edge", () => ($("#graph").style.cursor = "pointer"));
    S.cy.on("mouseout", "node,edge", () => ($("#graph").style.cursor = ""));
    startDrift();
  }

  // ---------- ふわふわ漂う動き ----------
  // レイアウト後の位置を基点に、各ノードを小さな楕円軌道でゆっくり揺らす。
  // ドラッグ中のノードは止め、離した位置を新しい基点にする。OS の「視差効果を減らす」設定では止める。
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const driftOn = !reduceMotion.matches;
  function startDrift() {
    const cy = S.cy; if (!cy) return;
    const base = new Map();
    cy.nodes().forEach((n, i) => {
      const id = n.id();
      const amp = id === JESUS ? 2 : 4 + (i % 5);           // 中心のイエスは控えめに
      base.set(id, { ...n.position(), amp, ph: i * 2.399, sp: 0.00035 + (i % 7) * 0.00004 });
    });
    cy.on("grab", "node", (ev) => (ev.target.scratch("_held", true)));
    cy.on("free", "node", (ev) => {
      const n = ev.target, b = base.get(n.id()); n.scratch("_held", false);
      if (b) { const t = performance.now(); Object.assign(b, { x: n.position("x") - Math.sin(t * b.sp + b.ph) * b.amp, y: n.position("y") - Math.cos(t * b.sp * 0.8 + b.ph) * b.amp }); }
    });
    let last = 0;
    const tick = (t) => {
      if (S.cy !== cy || cy.destroyed()) return;              // 描き直したら古いループは終わる
      requestAnimationFrame(tick);
      if (!driftOn || document.hidden || t - last < 33) return; // 約30fps
      last = t;
      cy.batch(() => base.forEach((b, id) => {
        const n = cy.getElementById(id);
        if (n.empty() || n.scratch("_held")) return;
        n.position({ x: b.x + Math.sin(t * b.sp + b.ph) * b.amp, y: b.y + Math.cos(t * b.sp * 0.8 + b.ph) * b.amp });
      }));
    };
    requestAnimationFrame(tick);
  }

  function highlight(nodeIds, edgeIds) {
    const cy = S.cy; if (!cy) return;
    cy.elements().removeClass("faded hl");
    if (!nodeIds.length && !edgeIds.length) return;
    const keep = cy.collection();
    nodeIds.forEach((id) => keep.merge(cy.getElementById(id)));
    edgeIds.forEach((id) => keep.merge(cy.getElementById(id)));
    keep.addClass("hl");
    cy.elements().not(keep).not(keep.connectedNodes()).addClass("faded");
    if (nodeIds.length === 1 && !edgeIds.length) {
      const n = cy.getElementById(nodeIds[0]);
      n.connectedEdges().removeClass("faded"); n.neighborhood().removeClass("faded");
    }
  }

  // ---------- パネル ----------
  const panel = () => $("#panel");
  function sceneMeta(sc) {
    const pl = sc.place && S.places[sc.place.id];
    return `${fmtRef(sc.ref)}${pl ? ` ・ ${esc(pl.ja)}${sc.place.stated ? "" : "（推定）"}` : ""}${sc.time_ja ? ` ・ ${esc(sc.time_ja)}` : ""}`;
  }
  function sceneCard(sc, inner = "") {
    return `<div class="scene"><div class="st" data-go="s=${sc.id}">${esc(sc.title_ja)}</div>` +
      `<div class="meta">${sceneMeta(sc)}</div>${inner}</div>`;
  }

  function showWelcome() {
    const avail = S.manifest.books.filter((b) => b.available);
    const top = [...S.edges.values()].filter((e) => e.a === JESUS || e.b === JESUS)
      .sort((x, y) => y.count - x.count).slice(0, 12);
    panel().innerHTML = `<div class="welcome"><h2>福音書の対話グラフ</h2>
      <p>福音書に記された会話を、だれがだれに語ったかでつないだ図です。中心がイエス、円が人物や集団、線が対話です。</p>
      <p>円をクリックするとその人物の登場場面、線をクリックすると二者のやりとりを本文つきで表示します。</p>
      <p class="sub">収録: ${avail.map((b) => `${esc(b.ja)}（${b.scene_count}場面・${b.utterance_count}発話）`).join("、")}。
      ${S.manifest.books.filter((b) => !b.available).map((b) => b.ja_short).join("・")}は準備中です。</p>
      <h3>イエスとよく話す相手</h3><div class="chips">${top.map((e) => {
        const o = e.a === JESUS ? e.b : e.a;
        return `<button class="chip" data-go="e=${e.key}">${esc(pname(o))}<b>${e.count}</b></button>`; }).join("")}</div>
      <h3>場面の一覧</h3>${S.scenes.map((sc) => sceneCard(sc)).join("")}</div>`;
    highlight([], []);
  }

  function portraitNote(id) {
    const pt = S.portraits[id]; if (!pt) return "";
    const wk = S.works[pt.work] || {};
    return `<p class="note">円の顔: ${esc(wk.ja || "")}の${esc(pt.figure_ja)}${pt.note_ja ? `（${esc(pt.note_ja)}）` : ""}</p>`;
  }

  function showPerson(id) {
    const p = S.persons[id]; const s = S.stats[id];
    if (!p || !s) return showWelcome();
    const partners = [...S.edges.values()].filter((e) => e.a === id || e.b === id)
      .sort((x, y) => y.count - x.count);
    const scenes = S.scenes.filter((sc) => s.scenes.has(sc.id));
    panel().innerHTML = `<button class="link back" data-go="">← 最初の画面</button>
      <h2>${esc(p.ja)}</h2><div class="sub">${esc(p.en)} ・ ${TYPE_LABEL[p.type] || ""} ・ 話した回数 ${s.spoke} ・ 話しかけられた回数 ${s.heard}</div>
      ${p.note ? `<p class="note">${esc(p.note)}</p>` : ""}${portraitNote(id)}
      <h3>対話の相手</h3><div class="chips">${partners.map((e) =>
        `<button class="chip" data-go="e=${e.key}">${esc(pname(e.a === id ? e.b : e.a))}<b>${e.count}</b></button>`).join("") || '<span class="sub">なし</span>'}</div>
      <h3>登場する場面（${scenes.length}）</h3>${scenes.map((sc) => sceneCard(sc)).join("")}`;
    highlight([id], []);
  }

  function showEdge(key) {
    const e = S.edges.get(key);
    if (!e) return showWelcome();
    // イエスを左に
    const [a, b] = e.b === JESUS ? [e.b, e.a] : [e.a, e.b];
    const ab = e.dir[`${a}>${b}`] || 0, ba = e.dir[`${b}>${a}`] || 0;
    const byScene = new Map();
    for (const u of e.utts) { const sid = u.id.split(".u")[0]; (byScene.get(sid) || byScene.set(sid, []).get(sid)).push(u); }
    const html = [...byScene.entries()].map(([sid, us]) => sceneCard(S.sceneById[sid], us.map((u) => uttHtml(u, true)).join(""))).join("");
    panel().innerHTML = `<button class="link back" data-go="">← 最初の画面</button>
      <h2><span class="lnk" data-go="p=${a}">${esc(pname(a))}</span> と <span class="lnk" data-go="p=${b}">${esc(pname(b))}</span></h2>
      <div class="sub">${esc(pname(a))} → ${esc(pname(b))}: ${ab}回 ・ ${esc(pname(b))} → ${esc(pname(a))}: ${ba}回 ・ ${byScene.size}場面</div>
      <div class="chips" style="margin-top:6px"><button class="chip" data-go="p=${a}">${esc(pname(a))}の詳細</button><button class="chip" data-go="p=${b}">${esc(pname(b))}の詳細</button></div>
      <h3>やりとり</h3>${html}`;
    highlight([], [key]);
  }

  function showScene(id) {
    const sc = S.sceneById[id];
    if (!sc) return showWelcome();
    const uttVerses = new Set(sc.utterances.flatMap((u) => verseRange(u.ref)));
    panel().innerHTML = `<button class="link back" data-go="">← 最初の画面</button>
      <h2>${esc(sc.title_ja)}</h2><div class="sub">${sceneMeta(sc)}</div>
      ${sc.disputed_text ? '<p class="note">この箇所は古い写本の多くに無く、後代の付加とされます（口語訳では〔 〕で囲まれています）。</p>' : ""}
      <p>${esc(sc.summary_ja)}</p>${sc.note_ja ? `<p class="note">${esc(sc.note_ja)}</p>` : ""}
      <h3>登場人物</h3><div class="chips">${sc.participants.map((p) => `<button class="chip" data-go="p=${p}">${esc(pname(p))}</button>`).join("")}</div>
      <h3>発話（${sc.utterances.length}）</h3>${sc.utterances.map((u) => uttHtml(u, false)).join("") || '<p class="sub">直接の発話はありません</p>'}
      <h3>本文を通して読む <button class="link" id="toggle-passage">表示する</button></h3>
      <div class="passage" hidden>${verseRange(sc.ref).map((v) => verseHtml(v, uttVerses.has(v) ? "hl" : "")).join("")}
      <p class="sub">黄色の節は発話として取り出した部分です。</p></div>`;
    $("#toggle-passage").onclick = (ev) => {
      const p = $(".passage"); p.hidden = !p.hidden; ev.target.textContent = p.hidden ? "表示する" : "隠す";
    };
    const edgeIds = new Set();
    sc.utterances.forEach((u) => u.speakers.forEach((a) => u.addressees.forEach((b) => { if (a !== b) edgeIds.add(pairKey(a, b)); })));
    highlight(sc.participants, [...edgeIds]);
  }

  // ---------- ルーティング（URL の # で共有できる） ----------
  function go(h) { if (location.hash.slice(1) === h) route(); else location.hash = h; }
  function route() {
    const h = decodeURIComponent(location.hash.slice(1));
    const [k, v] = h.split("=");
    if (k === "p") showPerson(v); else if (k === "e") showEdge(v); else if (k === "s") showScene(v); else showWelcome();
    if (k) panel().scrollTop = 0;
  }

  // ---------- 起動 ----------
  async function loadBook(id) {
    if (S.books[id]) return;
    const m = S.manifest.books.find((b) => b.id === id);
    const d = await getJSON(m.file);
    const idx = {}; d.verse_order.forEach((v, i) => (idx[v] = i));
    S.books[id] = { scenes: d.scenes, verses: d.verses, order: d.verse_order, idx };
  }

  async function refresh() { rebuild(); drawGraph(); route(); }

  async function init() {
    const [man, per, pla, por] = await Promise.all([getJSON("data/books.json"), getJSON("data/persons.json"), getJSON("data/places.json"),
      getJSON("data/portraits.json").catch(() => ({ portraits: {}, works: {} }))]);
    S.manifest = man;
    per.persons.forEach((p) => (S.persons[p.id] = p));
    pla.places.forEach((p) => (S.places[p.id] = p));
    S.portraits = por.portraits || {}; S.works = por.works || {};

    const box = $("#books");
    for (const b of man.books) {
      const lab = document.createElement("label");
      lab.className = b.available ? "" : "off";
      lab.title = b.available ? b.ja : `${b.ja}（準備中）`;
      lab.innerHTML = `<input type="checkbox" value="${b.id}" ${b.available ? "checked" : "disabled"}> ${esc(b.ja_short)}`;
      box.appendChild(lab);
      if (b.available) S.selected.add(b.id);
    }
    await Promise.all([...S.selected].map(loadBook));

    if (man.ja_text !== "full") {
      S.lang = "en";
      document.querySelectorAll('#langs input').forEach((i) => { i.checked = i.value === "en"; if (i.value !== "en") { i.disabled = true; i.parentElement.className = "off"; } });
    }

    box.addEventListener("change", async (ev) => {
      const id = ev.target.value;
      if (ev.target.checked) { await loadBook(id); S.selected.add(id); } else S.selected.delete(id);
      if (!S.selected.size) { ev.target.checked = true; S.selected.add(id); return; }
      refresh();
    });
    document.querySelectorAll('input[name="view"]').forEach((i) => i.addEventListener("change", () => { S.view = i.value; drawGraph(); route(); }));
    document.querySelectorAll('input[name="lang"]').forEach((i) => i.addEventListener("change", () => { S.lang = i.value; route(); }));

    const dl = $("#person-list");
    dl.innerHTML = Object.values(S.persons).map((p) => `<option value="${esc(p.ja)}">`).join("");
    $("#search").addEventListener("change", (ev) => {
      const q = ev.target.value.trim(); if (!q) return;
      const p = Object.values(S.persons).find((x) => x.ja === q) || Object.values(S.persons).find((x) => x.ja.includes(q) || x.en.toLowerCase().includes(q.toLowerCase()));
      if (p) { go(`p=${p.id}`); const n = S.cy.getElementById(p.id); if (n.nonempty()) S.cy.animate({ center: { eles: n }, zoom: 1.4 }, { duration: 300 }); }
    });

    document.body.addEventListener("click", (ev) => {
      const t = ev.target.closest("[data-go]"); if (t) { ev.preventDefault(); go(t.dataset.go); }
    });
    window.addEventListener("hashchange", route);

    const tr = man.translations || {};
    $("#credits").innerHTML = `本文: ${man.ja_text === "full" ? `日本語 ${esc(tr.ja ? tr.ja.name : "口語訳")}、` : ""}英語 World English Bible（public domain）。
      グラフ描画: <a href="https://js.cytoscape.org/">Cytoscape.js</a>（MIT）。
      人物の顔: レオナルド・ダ・ヴィンチ「最後の晩餐」、ミケランジェロ「アダムの創造」ほか、名画11点から（パブリックドメイン、<a href="images/faces/README.md">出典</a>）。対話の区切りと話者の判定はこのサイト独自のものです。`;

    await refresh();
  }

  init().catch((e) => { panel().innerHTML = `<p>読み込みに失敗しました: ${esc(e.message)}</p>`; console.error(e); });
})();

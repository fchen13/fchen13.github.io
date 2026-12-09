/**
 * The Species by taxon view of prioritization.html (Fang, 2026-12-08; replaces
 * Coverage).
 *
 *   PrioritizationTaxa.render(host, {payload, onTaxon});
 *
 * Built from the submission payload and nothing else, as Coverage was: every
 * row carries Kingdom … Genus, so this view issues no request.
 *
 * ONE TREE (Fang, 2026-12-09). Kingdom › Phylum › Class › Order › Family ›
 * Genus, each taxon opening onto its children one rank down. Rows follow the
 * lineage, so a homonym (one genus name in two families, FIT-1) sits under each
 * of its parents on its own. Each taxon lists its 10 largest children, then
 * "All other N", then "Not specified" (the species with that rank blank), so
 * every level adds up to its parent. Beside each count, its share of the whole
 * list, so a percentage means the same at every depth.
 *
 * The workbook's SPECIES_BY_TAXON sheet keeps its kingdom and phylum pies and
 * six rank tables; this tab dropped its copies of both (the donuts and colour
 * squares on 2026-12-09, Fang). Every count here agrees with the sheet's.
 *
 * A taxon's name is a link (dotted underline): it opens Results filtered to
 * that taxon by its whole lineage, so the count shown there equals the row's.
 */

const PrioritizationTaxa = (function () {
  'use strict';

  /* Pinned by test_label_parity.py to the generator: `ranks` to
     DISTRIBUTION_RANKS' rank names, `top` to its Order/Family/Genus cut,
     `kingdoms` (names and order) to KINGDOM_STYLE, `unspecified` to
     UNSPECIFIED_SLICE's label. JSON, so the test reads it without a JS runtime. */
  const TREE = {
    "ranks": ["Kingdom", "Phylum", "Class", "Order", "Family", "Genus"],
    "top": 10,
    "kingdoms": {"Metazoa": "Metazoa (Animals)", "Viridiplantae": "Viridiplantae (Plants)",
                 "Fungi": "Fungi"},
    "unspecified": "Not specified"
  };

  const PLURAL = {
    Kingdom: 'kingdoms', Phylum: 'phyla', Class: 'classes', Order: 'orders',
    Family: 'families', Genus: 'genera',
  };
  const plural = (rank) => PLURAL[rank] || rank.toLowerCase() + 's';

  const esc = (value) => String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const num = (value) => (value || 0).toLocaleString();
  /* A blank string counts as unspecified, like a missing value (the sheet's rule). */
  const clean = (value) => String(value === null || value === undefined ? '' : value).trim();

  /* Share of the whole list, one decimal place; "<0.1%" rather than a 0.0% that
     would read as none. */
  function pct(n) {
    if (!root || !root.n || !n) return '';
    const share = (n * 100) / root.n;
    return share < 0.05 ? '<0.1%' : share.toFixed(1) + '%';
  }

  // ── styles ────────────────────────────────────────────────────────────────
  const STYLE_ID = 'ebp-taxa-styles';
  const STYLES = `
  .ebp-tx-head{display:flex; align-items:baseline; justify-content:space-between; gap:12px;
    flex-wrap:wrap; margin-bottom:10px;}
  .ebp-tx-head h2{margin:0;}
  .ebp-tx-tools{display:flex; gap:14px;}
  .ebp-tx-tools button{background:none; border:none; padding:0; font:inherit; font-size:13px;
    color:var(--green-glow,#5fd39a); cursor:pointer;}
  .ebp-tx-tools button:hover, .ebp-tx-tools button:focus-visible{text-decoration:underline;}
  /* Capped so a count stays within reach of its name on a wide screen. */
  table.ebp-tx-tree{width:100%; max-width:860px; border-collapse:collapse; font-size:13px;}
  .ebp-tx-tree th{text-align:left; font-weight:650; color:var(--paper-dim,#a6bcaf); padding:0 8px 6px 0;
    border-bottom:1px solid var(--line,#22362b);}
  .ebp-tx-tree td{padding:5px 8px 5px 0; border-bottom:1px solid var(--line-soft,#1a2a20); vertical-align:top;}
  .ebp-tx-tree tbody tr:hover{background:var(--ink-3,#14231b);}
  .ebp-tx-tree .num{text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; width:1%;}
  .ebp-tx-tree .pct{color:var(--paper-dim,#a6bcaf); padding-left:10px; padding-right:0; min-width:4.5em;}
  .ebp-tx-tree .rk{color:var(--paper-mute,#6f8a7b); white-space:nowrap; width:1%;}
  .ebp-tx-name{display:flex; align-items:baseline; gap:6px; min-width:0;}
  .ebp-tx-name > span{overflow-wrap:anywhere;}
  /* The open/close toggle; a leaf (genus) keeps the same space so names align. */
  .ebp-tx-tog, .ebp-tx-tog-sp{flex:none; width:18px; text-align:center;}
  .ebp-tx-tog{background:none; border:none; padding:0; font:inherit; font-size:11px; line-height:1;
    color:var(--paper-dim,#a6bcaf); cursor:pointer; transition:transform .12s;}
  .ebp-tx-tog:hover, .ebp-tx-tog:focus-visible{color:var(--green-glow,#5fd39a);}
  .ebp-tx-tog[aria-expanded="true"]{transform:rotate(90deg);}
  .ebp-tx-tree tr.d0 td{font-weight:650;}
  .ebp-tx-tree tr.other td{font-style:italic; color:var(--paper-dim,#a6bcaf);}
  .ebp-tx-tree tr.unspec td:first-child, .ebp-tx-tree tr.unspec td.num{color:var(--paper-dim,#a6bcaf);}
  .ebp-tx-tree tr.total td{font-weight:700; border-bottom:none; border-top:1px solid var(--line,#22362b);}
  /* The taxon name as a link: the row's own ink with a dotted underline, green
     on hover or keyboard focus (the page's in-page action colour; the link-out
     blue is for what leaves the site). Kept by Fang, 2026-12-09. */
  .ebp-tx-show{background:none; border:none; padding:0; font:inherit; color:inherit; text-align:left;
    cursor:pointer; border-bottom:1px dotted var(--paper-mute,#6f8a7b); overflow-wrap:anywhere;}
  .ebp-tx-show:hover, .ebp-tx-show:focus-visible{color:var(--green-glow,#5fd39a);
    border-bottom:1px solid var(--green-glow,#5fd39a);}
  .ebp-tx-empty{padding:26px 18px; text-align:center; color:var(--paper-mute,#6f8a7b); font-size:13px;}
  `;

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const tag = document.createElement('style');
    tag.id = STYLE_ID;
    tag.textContent = STYLES;
    document.head.appendChild(tag);
  }

  /* Code-point order, as Python sorts strings. */
  function cmp(a, b) { return a < b ? -1 : (a > b ? 1 : 0); }

  /* Kingdoms in the sheet's fixed order, any other after them. */
  function kingdomIndex(name) {
    const order = Object.keys(TREE.kingdoms);
    const i = order.indexOf(name);
    return i < 0 ? order.length : i;
  }

  // ── the tree ──────────────────────────────────────────────────────────────

  /**
   * Every lineage in the list, one node per taxon: {rank, name, depth, n, path,
   * parent, kids (Map name → node), key}. '' is a blank rank (Not specified),
   * and is a node like any other, so its own children still show.
   */
  function buildTree(rows, ranks) {
    const top = { rank: null, name: '', depth: -1, n: rows.length, path: [], parent: null,
      kids: new Map(), key: 'root' };
    index = new Map([[top.key, top]]);
    rows.forEach(function (row) {
      let node = top;
      ranks.forEach(function (rank, depth) {
        const name = clean(row[rank]);
        let kid = node.kids.get(name);
        if (!kid) {
          kid = { rank: rank, name: name, depth: depth, n: 0, parent: node, kids: new Map(),
            path: node.path.concat([{ rank: rank, name: name }]) };
          kid.key = node.key + '\u0001' + name;
          node.kids.set(name, kid);
          index.set(kid.key, kid);
        }
        kid.n += 1;
        node = kid;
      });
    });
    return top;
  }

  /* A node's children as the tree lists them: the 10 largest named ones, the
     rest folded into `other`, and the blank one (`unspec`) last. */
  function childrenOf(node) {
    if (node.listed) return node.listed;
    const named = Array.from(node.kids.values()).filter((k) => k.name !== '');
    if (node.depth === -1) {
      named.sort((a, b) => (kingdomIndex(a.name) - kingdomIndex(b.name)) || cmp(a.name, b.name));
    } else {
      named.sort((a, b) => (b.n - a.n) || cmp(a.name, b.name));
    }
    const shown = named.slice(0, TREE.top);
    const rest = named.slice(TREE.top);
    node.listed = {
      shown: shown,
      other: rest.length ? { count: rest.length, n: rest.reduce((sum, k) => sum + k.n, 0) } : null,
      unspec: node.kids.get('') || null,
    };
    return node.listed;
  }

  const isLeaf = (node) => node.depth === treeRanks.length - 1;

  /* What a row is called: a kingdom's friendly name, "Not specified" for a blank. */
  function labelOf(node) {
    if (node.name === '') return TREE.unspecified;
    if (node.rank === 'Kingdom' && TREE.kingdoms[node.name]) return TREE.kingdoms[node.name];
    return node.name;
  }

  /* Where a taxon sits, for the Results chip: " in Gastropoda", or ", phylum
     not specified" under a blank parent. */
  function context(node) {
    if (!node || node.depth < 0) return '';
    return node.name === '' ? ', ' + node.rank.toLowerCase() + ' not specified' : ' in ' + labelOf(node);
  }

  /* The same for the hover text, which reads "species … in Results". */
  function whereText(node) {
    if (!node || node.depth < 0) return '';
    return node.name === '' ? ' with no ' + node.rank.toLowerCase() : ' in ' + labelOf(node);
  }

  function link(inner, n, attrs, what) {
    if (!hooks.onTaxon || !n) return inner;
    return '<button type="button" class="ebp-tx-show"' + attrs + ' title="'
      + esc('Show the ' + num(n) + ' species ' + what + ' in Results') + '">' + inner + '</button>';
  }

  function counts(rank, n) {
    return '<td class="rk">' + esc(rank.toLowerCase()) + '</td>'
      + '<td class="num">' + num(n) + '</td><td class="num pct">' + pct(n) + '</td>';
  }

  function nodeRow(node) {
    const label = labelOf(node);
    const blank = node.name === '';
    const open = expanded.has(node.key);
    const name = node.rank === 'Genus' && !blank ? '<i>' + esc(label) + '</i>' : esc(label);
    const toggle = isLeaf(node) || !node.kids.size
      ? '<span class="ebp-tx-tog-sp"></span>'
      : '<button type="button" class="ebp-tx-tog" data-key="' + esc(node.key) + '" aria-expanded="'
        + open + '" aria-label="' + esc((open ? 'Hide ' : 'Show ') + 'the ' + plural(treeRanks[node.depth + 1])
        + ' in ' + label) + '">▶</button>';
    const what = blank
      ? 'with no ' + node.rank.toLowerCase() + (node.parent.depth >= 0 && node.parent.name === ''
        ? ' and no ' + node.parent.rank.toLowerCase() : whereText(node.parent))
      : 'in ' + label;
    return '<tr class="d' + node.depth + (blank ? ' unspec' : '') + '"><td><div class="ebp-tx-name"'
      + ' style="padding-left:' + (node.depth * 20) + 'px">' + toggle
      + '<span>' + link(name, node.n, ' data-key="' + esc(node.key) + '"', what) + '</span></div></td>'
      + counts(node.rank, node.n) + '</tr>';
  }

  function otherRow(node, other) {
    const rank = treeRanks[node.depth + 1];
    const text = 'All other ' + num(other.count) + ' ' + plural(rank);
    return '<tr class="other d' + (node.depth + 1) + '"><td><div class="ebp-tx-name" style="padding-left:'
      + ((node.depth + 1) * 20) + 'px"><span class="ebp-tx-tog-sp"></span><span>'
      + link(esc(text), other.n, ' data-other="' + esc(node.key) + '"',
        'in the other ' + num(other.count) + ' ' + plural(rank) + whereText(node))
      + '</span></div></td>' + counts(rank, other.n) + '</tr>';
  }

  /* The visible rows under `node`, depth first. */
  function rowsUnder(node, out) {
    const listed = childrenOf(node);
    const add = function (kid) {
      out.push(nodeRow(kid));
      if (expanded.has(kid.key) && !isLeaf(kid)) rowsUnder(kid, out);
    };
    listed.shown.forEach(add);
    if (listed.other) out.push(otherRow(node, listed.other));
    if (listed.unspec) add(listed.unspec);
    return out;
  }

  function drawTree() {
    const body = host && host.querySelector('.ebp-tx-tree tbody');
    if (!body) return;
    body.innerHTML = rowsUnder(root, []).join('')
      + '<tr class="total"><td>Total</td><td></td><td class="num">' + num(root.n)
      + '</td><td class="num pct">100%</td></tr>';
  }

  function shell() {
    return `<div class="ebp-tx">
    <section class="card">
      <div class="ebp-tx-head">
        <h2>Species by taxon</h2>
        <div class="ebp-tx-tools">
          <button type="button" data-act="expand">Expand all</button>
          <button type="button" data-act="collapse">Collapse all</button>
        </div>
      </div>
      <table class="ebp-tx-tree">
        <thead><tr><th>Taxon</th><th class="rk">Rank</th><th class="num">Species</th>
          <th class="num pct" title="Share of all the species in this list">% of list</th></tr></thead>
        <tbody></tbody>
      </table>
    </section>
    </div>`;
  }

  // ── state ─────────────────────────────────────────────────────────────────
  let hooks = {};
  let host = null;
  let root = null;
  let index = new Map();       // node key → node
  let treeRanks = [];
  let expanded = new Set();    // keys of the open nodes

  /* Every node the tree lists (shown or blank children, never the folded
     ones), for Expand all. */
  function listedNodes(node, out) {
    const listed = childrenOf(node);
    listed.shown.concat(listed.unspec ? [listed.unspec] : []).forEach(function (kid) {
      if (isLeaf(kid) || !kid.kids.size) return;
      out.push(kid.key);
      listedNodes(kid, out);
    });
    return out;
  }

  function onClick(event) {
    const tool = event.target.closest('.ebp-tx-tools button');
    if (tool) {
      expanded = tool.dataset.act === 'expand' ? new Set(listedNodes(root, [])) : new Set();
      drawTree();
      return;
    }
    const toggle = event.target.closest('.ebp-tx-tog');
    if (toggle) {
      const key = toggle.dataset.key;
      if (expanded.has(key)) expanded.delete(key); else expanded.add(key);
      drawTree();
      /* The row was redrawn: keep keyboard focus on its toggle. */
      const again = Array.from(host.querySelectorAll('.ebp-tx-tog')).find((b) => b.dataset.key === key);
      if (again) again.focus();
      return;
    }
    const button = event.target.closest('.ebp-tx-show');
    if (!button || !hooks.onTaxon) return;
    if (button.dataset.other) {
      /* "All other N": every taxon one rank down but the ones listed. */
      const node = index.get(button.dataset.other);
      const listed = childrenOf(node);
      const rank = treeRanks[node.depth + 1];
      hooks.onTaxon({
        path: node.path, rank: rank, others: listed.shown.map((k) => k.name),
        chip: { rank: rank, name: 'all other ' + num(listed.other.count) + ' ' + plural(rank),
          context: context(node) },
      });
      return;
    }
    const node = index.get(button.dataset.key);
    if (!node) return;
    hooks.onTaxon({
      path: node.path,
      chip: { rank: node.rank, name: node.name === '' ? 'not specified' : labelOf(node),
        italic: node.rank === 'Genus' && node.name !== '', context: context(node.parent) },
    });
  }

  /**
   * Render the Species by taxon view.
   *
   * @param {Element} target
   * @param {{payload: object, onTaxon?: function}} opts
   *        onTaxon({path, rank?, others?, chip}) — a click on a taxon's name; the
   *        page opens Results filtered to it (see filterTaxon in
   *        prioritization_results.js). Without the hook names are plain text.
   */
  function render(target, opts) {
    injectStyles();
    hooks = opts || {};
    const payload = hooks.payload || {};
    const rows = payload.results || [];
    host = target;
    const sample = rows.length ? rows[0] : {};
    treeRanks = TREE.ranks.filter((rank) => Object.prototype.hasOwnProperty.call(sample, rank));
    if (!rows.length || !treeRanks.length) {
      root = null;
      host.innerHTML = '<div class="ebp-tx-empty">No species to place in the tree.</div>';
      return;
    }
    root = buildTree(rows, treeRanks);
    /* Kingdoms open onto their phyla at first. */
    const first = childrenOf(root);
    expanded = new Set(first.shown.concat(first.unspec ? [first.unspec] : [])
      .filter((k) => !isLeaf(k) && k.kids.size).map((k) => k.key));
    host.innerHTML = shell();
    drawTree();

    /* On the view's own wrapper, which each render replaces, so a second
       submission does not bind a second listener. */
    host.querySelector('.ebp-tx').addEventListener('click', onClick);
  }

  return { render: render };
})();

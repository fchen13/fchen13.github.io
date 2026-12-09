/**
 * The Coverage view — what THIS LIST is made of, and where it fills gaps in the
 * assembly tree. [Task 6; Species by taxon merged in, Fang, 2026-12-09]
 *
 *   PrioritizationCoverage.render(host, {payload, onTaxon});
 *
 * Built from the submission payload and nothing else. Every row already carries
 * Kingdom … Genus, `Phylogenetic_Novelty` and `Has_Assembly`, so this view
 * issues no request, needs no endpoint, and cannot disagree with the Results
 * table — it is the same rows, grouped by lineage instead of listed.
 *
 * ONE TREE. Kingdom › Phylum › Class › Order › Family › Genus, each taxon
 * opening onto its children one rank down. Rows follow the lineage, so a
 * homonym (one genus name in two families, FIT-1) sits under each of its
 * parents on its own. Each taxon lists its 10 largest children, then "All other
 * N", then "Not specified" (the species with that rank blank), so every level
 * adds up to its parent. Each row: its species count, its share of the whole
 * list, and the coverage bar.
 *
 * NOT the deferred network page. C.0 (`prioritization_network.html` +
 * `/api/catalog/first-in-taxa-summary`) answers "where are the gaps across all
 * ~24,000 assemblies", which needs the reference catalog and a different
 * denominator. This one answers "of the species I submitted, where would they
 * be firsts" — denominator: your list.
 *
 * THE THREE-WAY SPLIT IS THE WHOLE POINT, and folding it to two would be a lie.
 * Within a taxon a species is one of:
 *
 *   * NOVEL        — would be a first at some level (`Phylogenetic_Novelty` is
 *                    one of the five clade firsts), broken down by how broad that first is.
 *   * COVERED      — an assembly exists, or the taxon is already represented
 *                    (`Species Covered` / `Species First`). A real finding.
 *   * UNDETERMINED — `Not Determined` (`Unknown_G` / `Unknown_S` / `Unknown` until
 *                    2026-12-01, `Not Assessed` until 2026-12-08): not found in GoaT, or
 *                    found with no lineage. **This is not "no gap here."** A
 *                    taxon that is 40% undetermined is one we cannot speak
 *                    about, and drawing it as covered would turn missing evidence
 *                    into a negative finding — the one error this whole tool
 *                    exists to avoid making.
 *
 * The workbook's SPECIES_BY_TAXON sheet keeps its kingdom and phylum pies and
 * six rank tables; every count here agrees with the sheet's.
 *
 * A taxon's name is a link (dotted underline): it opens Results filtered to
 * that taxon by its whole lineage, so the count shown there equals the row's.
 */

const PrioritizationCoverage = (function () {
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

  /* Broadest first — the ordering the workbook sorts by and the one the colour
     ramp encodes. A species is counted at exactly one of these: its
     `Phylogenetic_Novelty`, which is already the broadest level it is first at. */
  const NOVEL_LEVELS = [
    ['Phylum First', 'Phylum'], ['Class First', 'Class'], ['Order First', 'Order'],
    ['Family First', 'Family'], ['Genus First', 'Genus'],
  ];
  const NOVEL = NOVEL_LEVELS.map((level) => level[0]);
  const UNDETERMINED = ['Not Determined'];

  /* Every colour here is a label's workbook fill, read from Panel B's table
     (FILL_TAX in prioritization_species.js), so a segment matches the chip in
     Results and the cell in ALL_SPECIES (Fang, 2026-11-06). Novel = the green
     ramp, darkest = broadest gap; covered = Species First's pale green; not determined =
     solid grey. Grey if this view is ever loaded without Panel B. */
  let warned = false;
  function swatch(label) {
    const ready = typeof PrioritizationSpecies !== 'undefined' && PrioritizationSpecies.fill;
    if (!ready && !warned) {
      warned = true;
      console.warn('Coverage: prioritization_species.js has no label colours (missing, or an '
        + 'older cached copy), so every segment is drawn grey. Reload with the cache cleared.');
    }
    const found = ready ? PrioritizationSpecies.fill('tax', label) : null;
    return found ? found.fill : '#9e9e9e';
  }

  /* Not determined: solid, like the other segments (Fang, 2026-11-06; it was a
     hatch). Not the workbook's grey (Unknown_G's BDBDBD when this was set): beside Species First's pale green that
     scores OKLab dE 8.8, under the dataviz floor of 15. #8a8a8a clears covered and
     every green step (worst dE 15.7 normal vision, 8.6 colour-blind) and reads
     against the empty track at 3.2:1. */
  const UNDETERMINED_GREY = '#8a8a8a';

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
  const STYLE_ID = 'ebp-coverage-styles';
  const STYLES = `
  .ebp-cov-lede{font-size:14px; color:var(--paper-dim,#a6bcaf); line-height:1.6; margin:0 0 16px;}
  .ebp-cov-lede b{color:var(--paper,#e9f2ec); font-variant-numeric:tabular-nums;}

  .ebp-cov-key{display:flex; gap:14px 18px; flex-wrap:wrap; align-items:center; margin-bottom:14px;
    font-size:13px; color:var(--paper-dim,#a6bcaf);}
  .ebp-cov-key span{display:inline-flex; align-items:center; gap:6px;}
  .ebp-cov-key i{width:11px; height:11px; border-radius:3px; display:inline-block;}

  .ebp-tx-head{display:flex; align-items:baseline; justify-content:space-between; gap:12px;
    flex-wrap:wrap; margin-bottom:10px;}
  .ebp-tx-head h2{margin:0;}
  .ebp-tx-tools{display:flex; gap:14px;}
  .ebp-tx-tools button{background:none; border:none; padding:0; font:inherit; font-size:13px;
    color:var(--green-glow,#5fd39a); cursor:pointer;}
  .ebp-tx-tools button:hover, .ebp-tx-tools button:focus-visible{text-decoration:underline;}
  table.ebp-tx-tree{width:100%; border-collapse:collapse; font-size:13px;}
  .ebp-tx-tree th{text-align:left; font-weight:650; color:var(--paper-dim,#a6bcaf); padding:0 8px 6px 0;
    border-bottom:1px solid var(--line,#22362b);}
  .ebp-tx-tree td{padding:5px 8px 5px 0; border-bottom:1px solid var(--line-soft,#1a2a20); vertical-align:middle;}
  .ebp-tx-tree tbody tr:hover{background:var(--ink-3,#14231b);}
  .ebp-tx-tree .num{text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; width:1%;}
  .ebp-tx-tree .pct{color:var(--paper-dim,#a6bcaf); padding-left:10px; min-width:4.5em;}
  .ebp-tx-tree .rk{color:var(--paper-mute,#6f8a7b); white-space:nowrap; width:1%;}
  .ebp-tx-tree .cov{width:34%; padding-left:14px; padding-right:0;}
  /* Indent per depth, narrower on a phone so a genus name keeps its room. */
  .ebp-tx-name{display:flex; align-items:baseline; gap:6px; min-width:0;
    padding-left:calc(var(--d, 0) * 20px);}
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

  /* Segments size by flex-grow = their species count, so they always fill the bar
     exactly, and a 2px gap of track separates neighbours, so two close colours
     still read as two. Each bar's LENGTH is its species count on one scale for
     the whole tree, the largest kingdom (Fang, 2026-11-06: sizes must read as
     sizes), so a genus reads as a piece of its family. min-width keeps a
     1-species row visible. */
  .ebp-cov-bar{display:flex; gap:2px; height:13px; border-radius:4px; overflow:hidden; min-width:6px;
    background:var(--ink,#0b1310); border:1px solid var(--line,#22362b);}
  .ebp-cov-bar i{display:block; height:100%; flex:0 1 0; min-width:2px;}
  /* Solid grey; see UNDETERMINED_GREY. (No backticks in this block — it lives
     inside a template literal.) */
  .ebp-cov-bar i.un{background:#8a8a8a;}

  .ebp-cov-empty{padding:26px 18px; text-align:center; color:var(--paper-mute,#6f8a7b); font-size:13px;}
  @media (max-width:720px){
    .ebp-tx-tree .rk{display:none;}
    .ebp-tx-name{padding-left:calc(var(--d, 0) * 11px);}
    .ebp-tx-tree .cov{width:28%; padding-left:8px;}
    .ebp-tx-tree .pct{padding-left:6px; min-width:3.5em;}
  }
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

  // ── the three-way split ───────────────────────────────────────────────────

  const emptySplit = () => ({ n: 0, novel: 0, covered: 0, undetermined: 0, levels: {} });

  function addRow(split, label) {
    split.n += 1;
    if (NOVEL.indexOf(label) >= 0) {
      split.novel += 1;
      split.levels[label] = (split.levels[label] || 0) + 1;
    } else if (UNDETERMINED.indexOf(label) >= 0) {
      split.undetermined += 1;
    } else {
      split.covered += 1;
    }
  }

  function addSplit(into, from) {
    into.n += from.n; into.novel += from.novel; into.covered += from.covered;
    into.undetermined += from.undetermined;
    Object.keys(from.levels).forEach(function (label) {
      into.levels[label] = (into.levels[label] || 0) + from.levels[label];
    });
    return into;
  }

  // ── the tree ──────────────────────────────────────────────────────────────

  /**
   * Every lineage in the list, one node per taxon: {rank, name, depth, path,
   * parent, kids (Map name → node), key} plus the split (n, novel, covered,
   * undetermined, levels). '' is a blank rank (Not specified), and is a node
   * like any other, so its own children still show.
   */
  function buildTree(rows, ranks) {
    const top = Object.assign(emptySplit(), { rank: null, name: '', depth: -1, path: [],
      parent: null, kids: new Map(), key: 'root' });
    index = new Map([[top.key, top]]);
    rows.forEach(function (row) {
      const label = row.Phylogenetic_Novelty;
      addRow(top, label);
      let node = top;
      ranks.forEach(function (rank, depth) {
        const name = clean(row[rank]);
        let kid = node.kids.get(name);
        if (!kid) {
          kid = Object.assign(emptySplit(), { rank: rank, name: name, depth: depth, parent: node,
            kids: new Map(), path: node.path.concat([{ rank: rank, name: name }]) });
          kid.key = node.key + '\u0001' + name;
          node.kids.set(name, kid);
          index.set(kid.key, kid);
        }
        addRow(kid, label);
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
      other: rest.length
        ? Object.assign(rest.reduce((sum, k) => addSplit(sum, k), emptySplit()), { count: rest.length })
        : null,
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

  // ── rendering ─────────────────────────────────────────────────────────────

  /* The coverage bar: green segments by how broad the first is, then covered,
     then not determined; each segment's count in its hover text, the whole
     split in the bar's accessible name. */
  function bar(split) {
    const segments = NOVEL_LEVELS
      .filter((level) => split.levels[level[0]])
      .map(function (level) {
        const count = split.levels[level[0]];
        return '<i style="flex-grow:' + count + '; background:' + swatch(level[0]) + '" title="'
          + esc(count + ' would be the first assembly in its ' + level[1].toLowerCase()) + '"></i>';
      }).join('');
    const covered = split.covered
      ? '<i style="flex-grow:' + split.covered + '; background:' + swatch('Species First') + '" title="'
        + esc(split.covered + ' already covered — an assembly exists, or the taxon is already '
          + 'represented by a sequenced species') + '"></i>'
      : '';
    const undetermined = split.undetermined
      ? '<i class="un" style="flex-grow:' + split.undetermined + '" title="'
        + esc(split.undetermined + ' could not be determined — not found in GoaT, or found without '
          + 'lineage. Not the same as “no gap here”; verify these names.') + '"></i>'
      : '';
    const width = Math.min(100, (split.n / scaleMax) * 100);
    const said = num(split.novel) + ' would be firsts, ' + num(split.covered) + ' already covered'
      + (split.undetermined ? ', ' + num(split.undetermined) + ' not determined' : '');
    return '<div class="ebp-cov-bar" role="img" aria-label="' + esc(said) + '" style="width:'
      + width.toFixed(2) + '%">' + segments + covered + undetermined + '</div>';
  }

  function link(inner, n, attrs, what) {
    if (!hooks.onTaxon || !n) return inner;
    return '<button type="button" class="ebp-tx-show"' + attrs + ' title="'
      + esc('Show the ' + num(n) + ' species ' + what + ' in Results') + '">' + inner + '</button>';
  }

  function cells(rank, split) {
    return '<td class="rk">' + esc(rank.toLowerCase()) + '</td>'
      + '<td class="num">' + num(split.n) + '</td><td class="num pct">' + pct(split.n) + '</td>'
      + '<td class="cov">' + bar(split) + '</td>';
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
      + ' style="--d:' + node.depth + '">' + toggle
      + '<span>' + link(name, node.n, ' data-key="' + esc(node.key) + '"', what) + '</span></div></td>'
      + cells(node.rank, node) + '</tr>';
  }

  function otherRow(node, other) {
    const rank = treeRanks[node.depth + 1];
    const text = 'All other ' + num(other.count) + ' ' + plural(rank);
    return '<tr class="other d' + (node.depth + 1) + '"><td><div class="ebp-tx-name" style="--d:'
      + (node.depth + 1) + '"><span class="ebp-tx-tog-sp"></span><span>'
      + link(esc(text), other.n, ' data-other="' + esc(node.key) + '"',
        'in the other ' + num(other.count) + ' ' + plural(rank) + whereText(node))
      + '</span></div></td>' + cells(rank, other) + '</tr>';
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
      + '<tr class="total"><td>Total</td><td class="rk"></td><td class="num">' + num(root.n)
      + '</td><td class="num pct">100%</td><td class="cov">' + bar(root) + '</td></tr>';
  }

  function shell(payload, rows) {
    const total = payload.species_count || rows.length;
    const counts = (payload.summary || {}).phylogenetic_novelty || {};
    const novel = NOVEL.reduce((sum, label) => sum + (counts[label] || 0), 0);
    const undetermined = UNDETERMINED.reduce((sum, label) => sum + (counts[label] || 0), 0);
    /* Phyla by name, as the lede always counted them; a blank phylum is not one. */
    const phyla = new Map();
    rows.forEach(function (row) {
      const name = clean(row.Phylum);
      if (!name) return;
      phyla.set(name, (phyla.get(name) || false) || NOVEL.indexOf(row.Phylogenetic_Novelty) >= 0);
    });
    const withFirsts = Array.from(phyla.values()).filter(Boolean).length;

    return `<div class="ebp-tx">
    <p class="ebp-cov-lede"><b>${num(novel)}</b> of <b>${num(total)}</b> species in this list would be
      the first assembly at some taxonomic level, spread across <b>${num(withFirsts)}</b> of
      <b>${num(phyla.size)}</b> phyla.${undetermined
        ? ' <b>' + num(undetermined) + '</b> could not be determined at all — those are a prompt to check '
          + 'the names, not a finding about the tree.'
        : ''}</p>

    <div class="ebp-cov-key">
      ${NOVEL_LEVELS.map((level) => '<span><i style="background:' + swatch(level[0]) + '"></i>first in '
        + level[1].toLowerCase() + '</span>').join('')}
      <span><i style="background:${swatch('Species First')}"></i>already covered</span>
      <span><i style="background:${UNDETERMINED_GREY}"></i>not determined</span>
    </div>

    <section class="card">
      <div class="ebp-tx-head">
        <h2>Your list by taxon</h2>
        <div class="ebp-tx-tools">
          <button type="button" data-act="expand">Expand all</button>
          <button type="button" data-act="collapse">Collapse all</button>
        </div>
      </div>
      <table class="ebp-tx-tree">
        <thead><tr><th>Taxon</th><th class="rk">Rank</th><th class="num">Species</th>
          <th class="num pct" title="Share of all the species in this list">% of list</th>
          <th class="cov" title="Firsts by level, already covered, not determined; hover a segment for its count">Coverage</th></tr></thead>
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
  let scaleMax = 1;            // species in the largest kingdom row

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
   * Render the Coverage view.
   *
   * @param {Element} target
   * @param {{payload: object, onTaxon?: function}} opts
   *        onTaxon({path, rank?, others?, chip}) — a click on a taxon's name; the
   *        page opens Results filtered to it (see filterTaxon in
   *        prioritization_results.js). Without the hook names are plain text.
   * @returns {{redraw: function}}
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
      host.innerHTML = '<div class="ebp-cov-empty">No species to place in the tree.</div>';
      return { redraw: function () {} };
    }
    root = buildTree(rows, treeRanks);
    const first = childrenOf(root);
    scaleMax = Math.max(1, ...first.shown.concat(first.unspec ? [first.unspec] : []).map((k) => k.n));
    /* Kingdoms open onto their phyla at first. */
    expanded = new Set(first.shown.concat(first.unspec ? [first.unspec] : [])
      .filter((k) => !isLeaf(k) && k.kids.size).map((k) => k.key));
    host.innerHTML = shell(payload, rows);
    drawTree();

    /* On the view's own wrapper, which each render replaces, so a second
       submission does not bind a second listener. */
    host.querySelector('.ebp-tx').addEventListener('click', onClick);
    /* Colours are read from Panel B's table at draw time; `redraw` stays for
       the contract the page's views share. */
    return { redraw: drawTree };
  }

  return { render: render };
})();

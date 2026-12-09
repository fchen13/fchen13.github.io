/**
 * The Results view of prioritization.html — one submission, every species. [Task 6]
 *
 *   const view = PrioritizationResults.render(host, {payload, exportUrl, onSpecies});
 *   view.redraw();   // after a theme flip, or when the tab becomes visible
 *
 * The two label columns the workbook is built around (CLAUDE.md, "Two
 * complementary label columns"), on screen: filter `Phylogenetic_Novelty` for
 * where the phylogenetic gaps are, filter `Genome_Status` for the species'
 * assembly and who is already on it, and read the combination. Both state
 * facts (D010). They are deliberately two controls and never one ranking — a
 * first-in-genus species that another project is already sequencing is a
 * coordination case, and a single score would bury it.
 *
 * EVERY NUMBER HERE COMES FROM THE PAYLOAD. Row values are the frame's own
 * columns and the tiles are `summary`, which the service computed with
 * `value_counts` over the same frame. Nothing is recounted client-side, so the
 * page and the Excel export cannot disagree about how many are `Open`.
 *
 * TWO THINGS THE TABLE MUST NOT SAY, both from CLAUDE.md:
 *
 *   1. **A PATH 1 species has no first-in-taxa answer, and `No` is not one.**
 *      Where an assembly exists the computation is skipped and the five
 *      `First_in_*` columns keep their default `No`. Drawn literally that is
 *      five red marks claiming five negative findings that were never made, so
 *      `Has_Assembly = Yes` renders the cell as not-applicable instead. That
 *      check — not the cell value — is the documented way to tell a computed
 *      `No` from a skipped one.
 *   2. **`Species Not in GoaT` is not "nothing to do", and `Not Determined` is not "novel".**
 *      Species Not in GoaT means the species was not found in GoaT, so its status
 *      could not be established at all; Not Determined, that its novelty could not. They are glossed as a prompt to check the name, in
 *      the same words Panel B uses — `PrioritizationSpecies.gloss()` is the one
 *      copy of that wording on the page.
 *
 * PANEL B OPENS FROM A ROW, but only where a row can be keyed to a stored
 * timeline. The history endpoint is keyed by *tracked list* + species name, and
 * a submission has no list identity (§12.6), so the caller passes `onSpecies`
 * only when the page was opened against a tracked list. With no list open the
 * names are plain text rather than dead links.
 */

const PrioritizationResults = (function () {
  'use strict';

  /* The workbook's own sort order (generate_prioritization_tool.py,
     PHYLOGENETIC_NOVELTY_RANK / GENOME_STATUS_RANK). Restated so the default
     row order on screen is the row order in the exported .xlsx — the same list
     read two ways should not be two orders. */
  const TAX_RANK = {
    'Phylum First': 1, 'Class First': 2, 'Order First': 3, 'Family First': 4, 'Genus First': 5,
    'Species First': 6, 'Species Covered': 7, 'Not Determined': 8,
  };
  const PROJ_RANK = {
    'Open': 1, 'Below EBP Standard': 2, 'Sampled': 3, 'Being Sequenced': 4,
    'Meets EBP Standard': 5, 'Species Not in GoaT': 6,
  };
  /* The five clade-level firsts. "Species First" also ends in " First" but is
     not one, so membership is asked of this list, never of the suffix. */
  const CLADE_FIRSTS = ['Phylum First', 'Class First', 'Order First', 'Family First', 'Genus First'];
  /* Most-threatened first, so a sort on this column answers "what is at risk".
     Anything outside the vocabulary — including NE (a blank before 2026-11-18),
     which means the cached IUCN release has no assessment for this name — sorts
     last. */
  const IUCN_RANK = { EX: 1, EW: 2, CR: 3, EN: 4, VU: 5, NT: 6, LC: 7, DD: 8 };
  const IUCN_THREATENED = { VU: 1, EN: 1, CR: 1, EW: 1, EX: 1 };

  const LEVELS = [
    ['G', 'Genus'], ['F', 'Family'], ['O', 'Order'], ['C', 'Class'], ['P', 'Phylum'],
  ];

  /* Rows are added to the DOM in pages of this size. A 3,000-species list is a
     real input (Liste_Roscoff is 3,122) and one innerHTML of 3,000 rows costs a
     visible freeze on every filter keystroke. The count line always states the
     full filtered total, so a page is a rendering limit and never a silent
     truncation. */
  const PAGE = 200;

  const esc = (value) => String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const num = (value) => (value || 0).toLocaleString();

  /* The chip class + gloss come from Panel B, which owns that wording (see its
     `gloss`). Degrades to a bare chip if this view is ever dropped into a page
     without it, rather than shipping a second copy of the text. */
  function gloss(kind, label) {
    if (typeof PrioritizationSpecies !== 'undefined' && PrioritizationSpecies.gloss) {
      return PrioritizationSpecies.gloss(kind, label);
    }
    return { cls: 'c-unknown', text: '' };
  }

  // ── styles ────────────────────────────────────────────────────────────────
  const STYLE_ID = 'ebp-results-styles';
  const STYLES = `
  .ebp-res-note{background:var(--ink-3,#14231b); border:1px solid var(--line,#22362b);
    color:var(--paper-dim,#a6bcaf); font-size:13px; border-radius:9px; padding:10px 14px;
    margin-bottom:14px; display:flex; gap:9px; align-items:flex-start; line-height:1.6;}
  .ebp-res-note b{color:var(--paper,#e9f2ec);}
  .ebp-res-warn{border-color:rgba(224,167,96,.3); background:rgba(224,167,96,.09); color:var(--warn-ink,#e0a760);}
  .ebp-res-warn b{color:var(--warn-ink,#e0a760);}
  .ebp-res-warn ul{margin:0; padding-left:18px;} .ebp-res-warn li{margin:2px 0;}

  .ebp-stats{display:grid; grid-template-columns:repeat(auto-fit,minmax(148px,1fr)); gap:12px; margin-bottom:18px;}
  .ebp-stat{background:var(--ink-2,#0f1a14); border:1px solid var(--line,#22362b); border-radius:10px;
    padding:13px 15px; position:relative; overflow:hidden;}
  .ebp-stat .n{font-size:26px; font-weight:750; letter-spacing:-.02em; font-variant-numeric:tabular-nums;}
  .ebp-stat .l{font-size:13px; color:var(--paper-dim,#a6bcaf); margin-top:1px; line-height:1.4;}
  .ebp-stat .stripe{position:absolute; left:0; top:0; bottom:0; width:4px;}
  .ebp-stat.s-total .n{color:var(--paper,#e9f2ec);}
  /* Each stripe is a label's workbook fill, set inline from Panel B's table (see
     stripe()). The numbers stay in text ink: several fills (Meets EBP Standard,
     the greys) are far too pale to be read as text. */
  .ebp-stat .n{color:var(--paper,#e9f2ec);}
  .ebp-stat.s-na .n{color:var(--paper-mute,#6f8a7b);}

  .ebp-res-charts{display:grid; grid-template-columns:1fr 1fr; gap:18px;}
  /* One title over each chart, centred on it and close to its bars (Fang,
     2026-11-20). The card h2 rule sets the 12px margin this one tightens. */
  .card h2.ebp-res-chart-h{text-align:center; margin-bottom:4px;}
  @media (max-width:760px){ .ebp-res-charts{grid-template-columns:1fr;} }
  .ebp-res-chart{height:190px;}
  .ebp-res-actions{display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-top:12px;}
  /* One line box for both, so the arrow glyph in Export cannot make it taller. */
  .ebp-res-actions .btn{line-height:20px;}
  .ebp-res-cap{font-size:13px; color:var(--paper-mute,#6f8a7b); margin:8px 0 0; line-height:1.5;}

  .ebp-filters{display:flex; gap:10px 14px; flex-wrap:wrap; align-items:center; margin-bottom:12px;}
  .ebp-filters label{font-size:13px; color:var(--paper-dim,#a6bcaf); font-weight:600;}
  .ebp-filters select,.ebp-filters input[type=search]{font:inherit; font-size:13px; padding:7px 9px;
    background:var(--ink,#0b1310); border:1px solid var(--line,#22362b); border-radius:7px; color:var(--paper,#e9f2ec);}
  .ebp-filters input[type=search]{min-width:190px;}
  .ebp-count-note{margin-left:auto; font-size:13px; color:var(--paper-mute,#6f8a7b); font-variant-numeric:tabular-nums;}
  .ebp-clear{background:none; border:none; font:inherit; font-size:13px; color:var(--green-glow,#5fd39a);
    cursor:pointer; text-decoration:underline; padding:0;}
  .ebp-clear[hidden]{display:none;}

  .ebp-tablewrap{background:var(--ink-2,#0f1a14); border:1px solid var(--line,#22362b); border-radius:12px; overflow:hidden;}
  .ebp-scroll{overflow-x:auto; max-height:70vh; overflow-y:auto;}
  table.ebp-data{width:100%; border-collapse:collapse; font-size:13px;}
  table.ebp-data thead th{position:sticky; top:0; z-index:2; background:var(--ink-2,#0f1a14); text-align:left;
    font-weight:650; color:var(--paper-dim,#a6bcaf); font-size:13px; text-transform:uppercase;
    letter-spacing:.03em; padding:11px 12px; border-bottom:1px solid var(--line,#22362b); white-space:nowrap;}
  table.ebp-data thead th.srt{cursor:pointer; user-select:none;}
  table.ebp-data thead th.srt:hover{color:var(--paper,#e9f2ec);}
  table.ebp-data thead th .ar{font-size:9px; margin-left:4px; color:var(--green-glow,#5fd39a);}
  table.ebp-data tbody td{padding:9px 12px; border-bottom:1px solid var(--line-soft,#1a2a20); white-space:nowrap;
    vertical-align:top;}
  table.ebp-data tbody tr:hover{background:var(--ink-3,#14231b);}
  .ebp-sci{font-style:italic;}
  .ebp-res-name{background:none; border:none; padding:0; font:inherit; font-style:italic; color:var(--paper,#e9f2ec);
    cursor:pointer; text-align:left; border-bottom:1px dotted var(--paper-mute,#6f8a7b);}
  .ebp-res-name:hover{color:var(--green-glow,#5fd39a); border-bottom-color:var(--green-glow,#5fd39a);}
  .ebp-res-name.sel{color:var(--green-glow,#5fd39a); border-bottom-style:solid;}
  .ebp-res-as{display:block; font-size:13px; color:var(--paper-mute,#6f8a7b); font-style:normal; margin-top:2px;}
  .ebp-res-chip{display:inline-block; padding:2.5px 8px; border-radius:999px; font-size:13px; font-weight:600;}
  .ebp-res-chip.c-novel{background:rgba(122,162,255,.14); color:var(--novel-ink,#7aa2ff);}
  .ebp-res-chip.c-covered{background:var(--ink-4,#1b2f24); color:var(--paper-mute,#6f8a7b);}
  .ebp-res-chip.c-new{background:rgba(63,191,127,.13); color:var(--green-glow,#5fd39a);}
  .ebp-res-chip.c-improve{background:rgba(224,167,96,.13); color:var(--improve-ink,#e0a760);}
  .ebp-res-chip.c-low{background:var(--ink-4,#1b2f24); color:var(--low-ink,#8595a0);}
  .ebp-res-chip.c-unknown{background:var(--ink-4,#1b2f24); color:var(--paper-mute,#6f8a7b);}
  .ebp-firsts{display:inline-flex; gap:4px; font-variant-numeric:tabular-nums;}
  .ebp-firsts b{width:19px; height:19px; border-radius:5px; font-size:13px; font-weight:700;
    display:inline-flex; align-items:center; justify-content:center; cursor:default;}
  /* The workbook's First_in_X fills (FIRST_IN_FILLS in generate_prioritization_tool.py,
     pinned by test_label_parity.py). No = already covered at that level, the answer
     needing least attention, so it recedes: light grey, muted letter. Unknown (no
     taxonomy at that level) is a step darker with a dashed edge, so a one-letter box
     never reads as a No. */
  .ebp-firsts b.y{background:#c6efce; color:#006100;}
  .ebp-firsts b.n{background:#f2f2f2; color:#666666;}
  .ebp-firsts b.u{background:#e0e0e0; color:#415047; border:1px dashed #8a8a8a; box-sizing:border-box;}
  .ebp-na{color:var(--paper-mute,#6f8a7b); cursor:default;}
  /* The taxon filter that a taxon name on the Species by taxon tab sets, shown
     as a removable chip. */
  .ebp-taxon{display:inline-flex; align-items:center; gap:6px; font-size:13px; padding:4px 6px 4px 11px;
    border-radius:999px; background:var(--ink-3,#14231b); border:1px solid var(--line,#22362b);
    color:var(--paper,#e9f2ec);}
  .ebp-taxon[hidden]{display:none;}
  .ebp-taxon button{background:none; border:none; padding:0 5px; font:inherit; font-size:15px; line-height:1;
    color:var(--paper-dim,#a6bcaf); cursor:pointer;}
  .ebp-taxon button:hover{color:var(--paper,#e9f2ec);}
  /* A taxon link scrolls the filter row into view; the margin keeps it below the top bar. */
  .ebp-filters{scroll-margin-top:84px;}
  .ebp-projects{max-width:230px; overflow:hidden; text-overflow:ellipsis;}
  .ebp-iucn{font-weight:700; font-size:13px;}
  .ebp-iucn.threat{color:var(--red,#e0736a);} .ebp-iucn.lc{color:var(--green-glow,#5fd39a);}
  .ebp-iucn.other{color:var(--paper-dim,#a6bcaf);}
  .ebp-iucn.none{color:var(--paper-mute,#6f8a7b); font-weight:400;}
  .ebp-iucn.chip{display:inline-block; padding:2.5px 8px; border-radius:999px;
    box-shadow:inset 0 0 0 1px rgba(18,33,26,.16);}
  .ebp-more{display:flex; justify-content:center; padding:12px; border-top:1px solid var(--line-soft,#1a2a20);}
  .ebp-more[hidden]{display:none;}
  .ebp-empty{padding:30px 16px; text-align:center; color:var(--paper-mute,#6f8a7b); font-size:13px;}
  `;

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const tag = document.createElement('style');
    tag.id = STYLE_ID;
    tag.textContent = STYLES;
    document.head.appendChild(tag);
  }

  // ── state ─────────────────────────────────────────────────────────────────
  let els = null;
  let rows = [];          // the payload's results, untouched
  let view = [];          // filtered + sorted
  let shown = 0;          // rows currently in the DOM
  let sort = { key: 'rank', dir: 1 };
  let charts = [];
  let hooks = {};
  /* The taxon filter set from the Species by taxon tab's tree: `path`, the
     lineage from kingdom down ([{rank, name}], '' for a blank rank), every step of
     which a row must match, so a homonym is told apart by its lineage. An "All
     other N" row also sets `rank` and `others`, the names shown above it at that
     rank: a row matches with any other non-blank name there. `chip` is what the
     chip says ({rank, name, italic, context}). The filtered count equals the
     tree row's count. */
  let taxon = null;

  const clean = (value) => String(value === null || value === undefined ? '' : value).trim();

  // ── cell renderers ────────────────────────────────────────────────────────

  function chip(kind, label) {
    if (!label) {
      return '<span class="ebp-res-chip c-unknown" title="This run produced no label for this species.">—</span>';
    }
    const g = gloss(kind, label);
    return '<span class="ebp-res-chip ' + g.cls + '"' + (g.style || '') + ' title="' + esc(label + (g.text ? ' — ' + g.text : ''))
      + '">' + esc(label) + '</span>';
  }

  function firsts(row) {
    /* PATH 1: an assembly exists, so first-in-taxa was never computed and the
       columns are at their default. Reported as not applicable — see the header
       note; this is the documented Has_Assembly check. */
    if (row.Has_Assembly === 'Yes') {
      return '<span class="ebp-na" title="An assembly already exists for this species, so first-in-taxa '
        + 'is not computed — an existing assembly rules out “first” at every level.">not applicable</span>';
    }
    return '<span class="ebp-firsts">' + LEVELS.map(function (level) {
      const value = row['First_in_' + level[1]];
      const cls = value === 'Yes' ? 'y' : (value === 'Unknown' || !value ? 'u' : 'n');
      const said = value || 'not reported';
      return '<b class="' + cls + '" title="' + esc('First in ' + level[1] + ': ' + said) + '">'
        + level[0] + '</b>';
    }).join('') + '</span>';
  }

  /* The status chip, with GoaT's assembly level under it wherever the species
     has one (2026-12-08). Level only, never span: see prioritization_species.js
     for why the two must not be shown together. */
  function status(row) {
    const level = clean(row.assembly_level);
    return chip('proj', row.Genome_Status) + (level
      ? '<span class="ebp-res-as" title="Assembly level of this species in GoaT">assembly: '
        + esc(level) + '</span>'
      : '');
  }

  function iucn(row) {
    const category = (row.IUCN_Category || '').trim();
    if (!category || category === 'NE' || category === 'NA') {
      /* Distinct from NT / DD below: this is "we have no assessment", which is a
         fact about our cached release, not a fact about the species. The backend
         writes NE for it since 2026-11-18, as the CLI and the workbook's
         INSTRUCTIONS do; a submission stored before then carries a blank, and
         both draw the same muted mark. */
      const shown = category || '—';
      return '<span class="ebp-iucn none" title="Not evaluated: no assessment for this name in our cached IUCN release.">'
        + esc(shown) + '</span>';
    }
    const trend = (row.IUCN_Population_Trend || '').trim();
    const title = ' title="' + esc(category + (trend ? ' · population ' + trend : '')) + '"';
    /* The workbook's fill for the category (Panel B's FILL_IUCN), so a CR reads
       orange here as in the IUCN_Category column (Fang, 2026-11-23). Falls back to
       the coloured text it replaced if Panel B is absent or has no fill for it. */
    const swatch = (typeof PrioritizationSpecies !== 'undefined' && PrioritizationSpecies.iucnFill)
      ? PrioritizationSpecies.iucnFill(category) : null;
    if (swatch) {
      return '<span class="ebp-iucn chip"' + title + ' style="background:' + swatch.fill
        + '; color:' + swatch.ink + '">' + esc(category) + '</span>';
    }
    const cls = IUCN_THREATENED[category] ? 'threat' : (category === 'LC' ? 'lc' : 'other');
    return '<span class="ebp-iucn ' + cls + '"' + title + '>' + esc(category) + '</span>';
  }

  function species(row, clickable) {
    const name = row['Scientific Name'] || '';
    /* The GoaT-resolved name, when it is not the name that was submitted. A
       standardised trinomial or a synonym redirect is exactly the kind of thing
       a PI should see rather than have to infer from a surprising result. It is
       the only thing given a second line: `Species_Note` restates what the two
       chips already say, so it rides along as the cell's tooltip instead of
       adding a line to every row of a 3,000-species list. */
    const resolved = (row.Species || '').trim();
    const differs = resolved && resolved !== String(name).trim();
    const note = row.Species_Note ? ' title="' + esc(row.Species_Note) + '"' : '';
    const cell = clickable
      ? '<button type="button" class="ebp-res-name" data-name="' + esc(name) + '"' + note + '>'
        + esc(name) + '</button>'
      : '<span class="ebp-sci"' + note + '>' + esc(name) + '</span>';
    return cell + (differs ? '<span class="ebp-res-as">GoaT: ' + esc(resolved) + '</span>' : '');
  }

  function projects(row) {
    const value = (row.Projects_Working_On_Species || '').trim();
    if (!value) return '<span class="ebp-na">—</span>';
    return '<div class="ebp-projects" title="' + esc(value) + '">' + esc(value) + '</div>';
  }

  /* As the workbook's goat_query_link reads (Fang, 2026-11-17): "open ↗" for
     the species' own record, "open genus ↗" where GoaT did not find the species
     and the link opens its genus instead. */
  function goat(row) {
    const link = (row.goat_query_link || '').trim();
    const status = (row.goat_lookup_status || '').trim();
    if (link) {
      const genus = status === 'not_found';
      return '<a href="' + esc(link) + '" target="_blank" rel="noopener noreferrer"'
        + (genus ? ' title="This name is not in GoaT; the link opens its genus."' : '')
        + '>' + (genus ? 'open genus ↗' : 'open ↗') + '</a>';
    }
    /* No link: for a not-found name that means its genus could not be used
       either (Not Determined), so novelty was NOT determined from it. */
    return '<span class="ebp-na" title="' + esc(status === 'not_found'
      ? 'Not in GoaT, and its genus could not be used either, so there is no record to open. Verify the name.'
      : 'No GoaT record was resolved for this name' + (status ? ' (' + status + ')' : '') + '.')
      + '">—</span>';
  }

  function rowHtml(row, clickable) {
    return '<tr>'
      + '<td>' + species(row, clickable) + '</td>'
      + '<td>' + chip('tax', row.Phylogenetic_Novelty) + '</td>'
      + '<td>' + status(row) + '</td>'
      + '<td>' + firsts(row) + '</td>'
      + '<td>' + projects(row) + '</td>'
      + '<td>' + iucn(row) + '</td>'
      + '<td>' + goat(row) + '</td>'
      + '</tr>';
  }

  function inTaxon(row) {
    if (!taxon.path.every((step) => clean(row[step.rank]) === step.name)) return false;
    if (!taxon.others) return true;
    const name = clean(row[taxon.rank]);
    return !!name && !taxon.others.has(name);
  }

  /* The chip naming the taxon filter, or hidden when there is none. */
  function drawTaxon() {
    if (!taxon) { els.taxon.hidden = true; els.taxon.innerHTML = ''; return; }
    const chip = taxon.chip;
    const name = chip.italic ? '<i>' + esc(chip.name) + '</i>' : esc(chip.name);
    els.taxon.innerHTML = esc(chip.rank) + ': ' + name + esc(chip.context || '')
      + '<button type="button" aria-label="Remove the taxon filter" title="Remove the taxon filter">×</button>';
    els.taxon.hidden = false;
  }

  // ── filter / sort ─────────────────────────────────────────────────────────

  const SORTERS = {
    rank: (row) => (TAX_RANK[row.Phylogenetic_Novelty] || 99) * 100 + (PROJ_RANK[row.Genome_Status] || 99),
    name: (row) => String(row['Scientific Name'] || '').toLowerCase(),
    tax: (row) => TAX_RANK[row.Phylogenetic_Novelty] || 99,
    proj: (row) => PROJ_RANK[row.Genome_Status] || 99,
    firsts: (row) => (row.Has_Assembly === 'Yes' ? 99
      : -LEVELS.filter((level) => row['First_in_' + level[1]] === 'Yes').length),
    iucn: (row) => IUCN_RANK[(row.IUCN_Category || '').trim()] || 99,
  };

  function apply() {
    const tax = els.tax.value;
    const proj = els.proj.value;
    const query = els.search.value.trim().toLowerCase();

    view = rows.filter(function (row) {
      if (tax && row.Phylogenetic_Novelty !== tax) return false;
      if (proj && row.Genome_Status !== proj) return false;
      if (taxon && !inTaxon(row)) return false;
      if (!query) return true;
      return ['Scientific Name', 'Species', 'Genus', 'Family', 'Order', 'Class', 'Phylum']
        .some((field) => String(row[field] || '').toLowerCase().indexOf(query) >= 0);
    });

    const key = SORTERS[sort.key] || SORTERS.rank;
    view = view.slice().sort(function (a, b) {
      const left = key(a);
      const right = key(b);
      if (left < right) return -sort.dir;
      if (left > right) return sort.dir;
      return 0;
    });

    els.clear.hidden = !(tax || proj || query || taxon);
    shown = 0;
    els.body.innerHTML = '';
    more();
  }

  /** Add the next page of rows. */
  function more() {
    const clickable = !!hooks.onSpecies;
    const next = view.slice(shown, shown + PAGE);
    if (next.length) {
      els.body.insertAdjacentHTML('beforeend', next.map((row) => rowHtml(row, clickable)).join(''));
      shown += next.length;
    }
    els.empty.hidden = view.length > 0;
    els.more.hidden = shown >= view.length;
    els.moreBtn.textContent = 'Show ' + num(Math.min(PAGE, view.length - shown)) + ' more';

    const total = rows.length;
    els.note.textContent = view.length === total
      ? 'Showing ' + num(shown) + ' of ' + num(total)
      : 'Showing ' + num(shown) + ' of ' + num(view.length) + ' matched · ' + num(total) + ' screened';
    if (hooks.onSpecies && typeof PrioritizationSpecies !== 'undefined') {
      const open = PrioritizationSpecies.openSpecies();
      if (open) markSelected(open);
    }
  }

  function markSelected(name) {
    els.body.querySelectorAll('.ebp-res-name').forEach(function (button) {
      button.classList.toggle('sel', button.dataset.name === name);
    });
  }

  // ── charts ────────────────────────────────────────────────────────────────

  /** A CSS variable's current value, with the dark default as a fallback. */
  /* Canvas text does not inherit the page's font, so ECharts is told it. */
  const FONT = "'Libre Franklin',-apple-system,'Segoe UI',sans-serif";

  function cssVar(name, fallback) {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name);
    return (value || '').trim() || fallback;
  }

  /* A bar takes its label's workbook fill (Panel B's FILL_TAX / FILL_PROJ), so the
     chart, the chips and the Excel cells are one colour code. The five clade
     firsts are already a ramp there, darkest = broadest gap, so no fading is
     applied here. */
  function colorFor(kind, label) {
    return gloss(kind, label).fill || cssVar('--paper-mute', '#6f8a7b');
  }

  /* Species Covered, Meets EBP Standard and the greys are near-white: a white bar
     on a white card reads as no bar, so those get an outline. */
  function isPale(hex) {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return false;
    const channel = (i) => parseInt(hex.slice(i, i + 2), 16) / 255;
    return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5) > 0.8;
  }

  /* A stat tile's stripe: the fill of the label it counts. */
  function stripe(kind, label) {
    const fill = gloss(kind, label).fill;
    return fill ? ' style="background:' + fill + '"' : '';
  }

  function option(kind, counts, rank) {
    const labels = Object.keys(counts)
      .filter((label) => counts[label])
      .sort((a, b) => (rank[a] || 99) - (rank[b] || 99));
    const dim = cssVar('--paper-dim', '#a6bcaf');
    const mute = cssVar('--paper-mute', '#6f8a7b');
    return {
      animation: false,
      /* `left` is padding OUTSIDE the space containLabel reserves for the axis
         labels. It is 8 rather than 0 because containLabel's measurement runs a
         couple of pixels short on the longest label, which clipped the first
         letter of the longest label against the canvas edge. */
      grid: { left: 8, right: 42, top: 4, bottom: 4, containLabel: true },
      tooltip: {
        trigger: 'item',
        formatter(point) {
          const g = gloss(kind, point.name);
          return '<b>' + esc(point.name) + '</b> · ' + num(point.value)
            + (g.text ? '<br><span style="opacity:.75">' + esc(g.text) + '</span>' : '');
        },
        extraCssText: 'max-width:280px; white-space:normal; line-height:1.5;',
      },
      xAxis: { type: 'value', show: false, max: 'dataMax' },
      yAxis: {
        type: 'category', data: labels, inverse: true,
        axisLine: { show: false }, axisTick: { show: false },
        axisLabel: { color: dim, fontSize: 13, fontFamily: FONT },
      },
      series: [{
        type: 'bar', barMaxWidth: 15,
        data: labels.map((label) => ({
          name: label, value: counts[label], itemStyle: (function (color) {
            const pale = isPale(color);
            return { color: color, borderRadius: 3, borderWidth: pale ? 1 : 0,
              borderColor: pale ? 'rgba(18,33,26,.35)' : 'transparent' };
          })(colorFor(kind, label)),
        })),
        label: { show: true, position: 'right', color: mute, fontSize: 13, fontFamily: FONT, formatter: (p) => num(p.value) },
      }],
    };
  }

  function buildCharts(summary) {
    if (typeof echarts === 'undefined' || !els.charts) return;
    charts = [
      [els.charts.querySelector('#ebp-chart-tax'), 'tax', summary.phylogenetic_novelty || {}, TAX_RANK],
      [els.charts.querySelector('#ebp-chart-proj'), 'proj', summary.genome_status || {}, PROJ_RANK],
    ].map(function (spec) {
      const instance = echarts.init(spec[0]);
      instance.setOption(option(spec[1], spec[2], spec[3]));
      return { instance: instance, kind: spec[1], counts: spec[2], rank: spec[3] };
    });
  }

  // ── markup ────────────────────────────────────────────────────────────────

  function options(counts, rank, all) {
    return '<option value="">' + all + '</option>' + Object.keys(counts)
      .filter((label) => counts[label])
      .sort((a, b) => (rank[a] || 99) - (rank[b] || 99))
      .map((label) => '<option value="' + esc(label) + '">' + esc(label) + ' (' + num(counts[label]) + ')</option>')
      .join('');
  }

  function shell(payload, opts) {
    const summary = payload.summary || {};
    const tax = summary.phylogenetic_novelty || {};
    const proj = summary.genome_status || {};
    const total = payload.species_count || (payload.results || []).length;
    const novel = CLADE_FIRSTS.reduce((sum, label) => sum + (tax[label] || 0), 0);
    const elsewhere = (proj['Being Sequenced'] || 0) + (proj.Sampled || 0)
      + (proj['Meets EBP Standard'] || 0);
    const reference = payload.reference_species_count;

    /* Which column of an upload the names were read from, and why (Fang,
       2026-11-16): the pick is a judgement wherever no column is headed
       "Scientific Name", so it is shown, not left to be inferred. Absent for a
       paste and for submissions stored before the field existed. */
    const NAME_BASIS = {
      'heading contains': ' (the first heading with “species” or “name”)',
      content: ' (its values read as species names)',
      'first column': ' (the first column: none read as species names)',
    };
    const nc = payload.name_column;
    /* The line at the top of Results (under the "Results" title until that
       was dropped as a repeat of the tab, 2026-11-29). The species count and the file name were
       dropped from it (Fang, 2026-11-17): the page header already shows both, and
       the count is the first stat tile. What is left says how the run was read. */
    const subParts = [];
    /* "Names from the “X” column of file.csv" (Fang, 2026-11-17). The file
       name comes with the payload since that day; for a run this page started
       itself, it falls back to the file it just uploaded. */
    const fileName = (nc && nc.file) || opts.fileName || '';
    if (nc && nc.column) {
      subParts.push('Names from the “' + esc(nc.column) + '” column'
        + (fileName ? ' of ' + esc(fileName) : '') + esc(NAME_BASIS[nc.basis] || ''));
    }
    if (reference) {
      subParts.push((subParts.length ? 's' : 'S') + 'creened against ' + num(reference)
        + ' species with assemblies in GoaT');
    }
    const subLine = subParts.length ? '<div class="vs">' + subParts.join(' · ') + '</div>' : '';

    const warnings = (payload.warnings || []).length
      ? '<div class="ebp-res-note ebp-res-warn"><span aria-hidden="true">▲</span><div><b>Worth reading '
        + 'before you act on this:</b><ul>'
        + payload.warnings.map((line) => '<li>' + esc(line) + '</li>').join('') + '</ul></div></div>'
      : '';

    /* The charts' caption says only what the charts need (Fang, 2026-11-17):
       what the two labels ask is the page strapline's job, and was said twice.
       Each chart carries its own title, so the caption no longer says which
       side is which (Fang, 2026-11-20). */
    const chartsCard = typeof echarts === 'undefined' ? '' : `
      <div class="card">
        <div class="ebp-res-charts">
          <div><h2 class="ebp-res-chart-h">Phylogenetic novelty</h2>
            <div id="ebp-chart-tax" class="ebp-res-chart"></div></div>
          <div><h2 class="ebp-res-chart-h">Genome status</h2>
            <div id="ebp-chart-proj" class="ebp-res-chart"></div></div>
        </div>
        <p class="ebp-res-cap">Both charts count the same species, so they do not add up to
          each other. A species can be a first in its genus <em>and</em> already be sequenced
          elsewhere: that is a coordination opportunity.</p>
      </div>`;

    return `
    <div class="view-head row">
      <div>
        <!-- No "Results" title: the tab above already says it (Fang, 2026-11-29). -->
        ${subLine}
        <!-- The view's two actions, side by side under the subtitle and the same
             size (Fang, 2026-11-17): Export keeps the green fill as the main
             action; the glossary is the outlined twin. "↩ New submission" stood
             beside Export until the same day; the Submit tab is the way back.
             The glossary needs no wiring: the document-level
             .ebp-help-open-link handler in prioritization_help.js picks it up. -->
        <div class="ebp-res-actions">
          ${opts.exportUrl
            ? '<a class="btn primary" id="ebp-res-export" href="' + esc(opts.exportUrl) + '">⤓ Export to Excel</a>'
            : ''}
          <button class="btn outline ebp-help-open-link" type="button"><span class="ebp-help-i" aria-hidden="true">i</span>How to read results <span aria-hidden="true">→</span></button>
        </div>
      </div>
    </div>

    ${warnings}

    <div class="ebp-stats">
      <div class="ebp-stat s-total"><div class="n">${num(total)}</div><div class="l">Species screened</div></div>
      <div class="ebp-stat s-novel"><span class="stripe"${stripe('tax', 'Order First')}></span><div class="n">${num(novel)}</div>
        <div class="l">First representative of its taxon</div></div>
      <div class="ebp-stat s-new"><span class="stripe"${stripe('proj', 'Open')}></span><div class="n">${num(proj.Open)}</div>
        <div class="l">Open — no active project</div></div>
      <div class="ebp-stat s-improve"><span class="stripe"${stripe('proj', 'Below EBP Standard')}></span><div class="n">${num(proj['Below EBP Standard'])}</div>
        <div class="l">Improvable assembly</div></div>
      <div class="ebp-stat s-low"><span class="stripe"${stripe('proj', 'Being Sequenced')}></span><div class="n">${num(elsewhere)}</div>
        <div class="l">Active or done elsewhere</div></div>
      <div class="ebp-stat s-na"><span class="stripe"${stripe('tax', 'Not Determined')}></span><div class="n">${num(proj['Species Not in GoaT'])}</div>
        <div class="l">Not found in GoaT — check the name</div></div>
    </div>

    ${chartsCard}

    <!-- The inline "How to read the two columns together" card was removed
         (Fang, 2026-11-30): "How to read results" already carries every
         combination. -->

    <div class="ebp-filters">
      <div><label for="ebp-f-tax">Novelty </label>
        <select id="ebp-f-tax">${options(tax, TAX_RANK, 'All novelty')}</select></div>
      <div><label for="ebp-f-proj">Status </label>
        <select id="ebp-f-proj">${options(proj, PROJ_RANK, 'All status')}</select></div>
      <input type="search" id="ebp-f-search" placeholder="Search name or lineage…" aria-label="Search species">
      <span class="ebp-taxon" id="ebp-f-taxon" hidden></span>
      <button type="button" class="ebp-clear" id="ebp-f-clear" hidden>clear filters</button>
      <span class="ebp-count-note" id="ebp-res-count"></span>
    </div>

    <!-- Panel B (A-T5) is moved in here, directly above the table it was opened from. -->
    <div id="tl-host-results"></div>

    <div class="ebp-tablewrap">
      <div class="ebp-scroll">
        <table class="ebp-data">
          <thead><tr>
            <th class="srt" data-sort="name">Species <span class="ar"></span></th>
            <th class="srt" data-sort="tax">Phylogenetic novelty <span class="ar"></span></th>
            <th class="srt" data-sort="proj">Genome status <span class="ar"></span></th>
            <th class="srt" data-sort="firsts">First in… (G·F·O·C·P) <span class="ar"></span></th>
            <th>Projects on this species</th>
            <th class="srt" data-sort="iucn">IUCN <span class="ar"></span></th>
            <th>GoaT</th>
          </tr></thead>
          <tbody id="ebp-res-body"></tbody>
        </table>
        <div class="ebp-empty" id="ebp-res-empty" hidden>No species match these filters.</div>
      </div>
      <div class="ebp-more" id="ebp-res-more" hidden>
        <button class="btn" id="ebp-res-morebtn" type="button">Show more</button>
      </div>
    </div>`;
  }

  // ── render ────────────────────────────────────────────────────────────────

  /**
   * Render one submission's results into `host`.
   *
   * @param {Element} host
   * @param {{payload: object, exportUrl?: string, source?: string,
   *          onSpecies?: function}} opts
   *        onSpecies(name) — pass only where a tracked list is open; without it
   *        the species names are text rather than links to nothing.
   * @returns {{redraw: function, select: function, filterTaxon: function, payload: object}}
   */
  function render(host, opts) {
    injectStyles();
    hooks = opts || {};
    charts.forEach((chart) => chart.instance.dispose());
    charts = [];

    const payload = hooks.payload || {};
    rows = payload.results || [];
    sort = { key: 'rank', dir: 1 };
    taxon = null;
    host.innerHTML = shell(payload, hooks);

    els = {
      filters: host.querySelector('.ebp-filters'),
      tax: host.querySelector('#ebp-f-tax'),
      proj: host.querySelector('#ebp-f-proj'),
      search: host.querySelector('#ebp-f-search'),
      taxon: host.querySelector('#ebp-f-taxon'),
      clear: host.querySelector('#ebp-f-clear'),
      note: host.querySelector('#ebp-res-count'),
      body: host.querySelector('#ebp-res-body'),
      empty: host.querySelector('#ebp-res-empty'),
      more: host.querySelector('#ebp-res-more'),
      moreBtn: host.querySelector('#ebp-res-morebtn'),
      charts: host.querySelector('.ebp-res-charts'),
      head: host.querySelector('thead'),
    };

    els.tax.addEventListener('change', apply);
    els.proj.addEventListener('change', apply);
    els.search.addEventListener('input', apply);
    els.clear.addEventListener('click', function () {
      els.tax.value = '';
      els.proj.value = '';
      els.search.value = '';
      taxon = null;
      drawTaxon();
      apply();
    });
    els.taxon.addEventListener('click', function (event) {
      if (!event.target.closest('button')) return;
      taxon = null;
      drawTaxon();
      apply();
    });
    els.moreBtn.addEventListener('click', more);

    els.head.addEventListener('click', function (event) {
      const th = event.target.closest('th.srt');
      if (!th) return;
      const key = th.dataset.sort;
      sort = { key: key, dir: sort.key === key ? -sort.dir : 1 };
      els.head.querySelectorAll('.ar').forEach((mark) => { mark.textContent = ''; });
      th.querySelector('.ar').textContent = sort.dir > 0 ? '▼' : '▲';
      apply();
    });

    if (hooks.onSpecies) {
      els.body.addEventListener('click', function (event) {
        const button = event.target.closest('.ebp-res-name');
        if (button) hooks.onSpecies(button.dataset.name);
      });
    }

    buildCharts(payload.summary || {});
    apply();

    return {
      payload: payload,
      /* ECharts sizes itself from a container that has no width while the tab is
         display:none, and its colours are read from the CSS variables — so this
         is called both when the view is shown and after a theme flip. */
      redraw() {
        charts.forEach(function (chart) {
          chart.instance.resize();
          chart.instance.setOption(option(chart.kind, chart.counts, chart.rank));
        });
      },
      /** Keep the row highlighted that matches the open timeline. */
      select: markSelected,
      /**
       * Show one taxon's species: a taxon name clicked on the Species by taxon tab.
       * The other filters are cleared so the count shown equals that row's.
       * Call after the Results view is on screen, or the scroll has nothing to
       * scroll to.
       * @param {{path: Array<{rank: string, name: string}>, rank?: string,
       *          others?: Array<string>, chip: {rank: string, name: string,
       *          italic?: boolean, context?: string}}} next  See `taxon` above.
       */
      filterTaxon(next) {
        taxon = {
          path: next.path.map((step) => ({ rank: step.rank, name: clean(step.name) })),
          rank: next.rank || null,
          others: next.others ? new Set(next.others.map(clean)) : null,
          chip: next.chip,
        };
        els.tax.value = '';
        els.proj.value = '';
        els.search.value = '';
        drawTaxon();
        apply();
        els.filters.scrollIntoView({ block: 'start' });
      },
    };
  }

  return { render: render };
})();

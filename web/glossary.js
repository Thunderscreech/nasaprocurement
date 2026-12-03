/* =====================================================================
   Plain-language explanations shown on hover / tap / keyboard focus.
   Written for space fans, not contracting officers.
   Any element with data-tip="..." gets a tooltip; tipAttr(key) looks a
   term up in GLOSSARY and returns the attribute string (or '').
   ===================================================================== */
const GLOSSARY = {
  // ---- Tabs ----
  'tab:contracts': "Contracts this bot follows on USAspending.gov, the government's official spending database, plus the orders placed under them.",
  'tab:mods': "Every change made to those contracts after they were signed: adding or removing money, extending deadlines, changing the work, or paperwork fixes.",
  'tab:notices': "Public announcements NASA posts on SAM.gov, the government's contracting bulletin board: requests for bids, market research, and award announcements. Often the first public sign that NASA wants to buy something.",

  // ---- Contract filters ----
  'Program': "The top-level contract something sits under. An umbrella contract and all the orders placed through it count as one program.",
  'Recipient': "The company or organization that holds the contract (the \"prime\" contractor). Subcontractors aren't listed in this data.",
  'State': "The state where the recipient company is based.",
  'Kind': "IDV: an umbrella contract that sets terms and a maximum value; actual work is bought through orders under it. Task / delivery orders: individual purchases made under an IDV. Standalone: a single contract with its own fixed scope.",
  'Action from': "Only count contract actions (awards and modifications) dated in this range. Totals, charts and the map update to match.",
  'Action type': "What kind of change a modification was, such as adding funds, exercising an option, or a paperwork update. Hover a type in the table for details.",
  '|Amount| ≥': "Only show modifications whose dollar change is at least this big, counting money removed (negative amounts) too.",
  'Search mod descriptions': "Also search the short notes written on each modification, not just contract names, companies and numbers.",
  'Include paused': "Also show contracts the bot no longer checks for updates, usually ones that have finished.",

  // ---- Contract KPIs / table ----
  'Contracts': "How many tracked contracts match your filters. IDVs are umbrella contracts; task orders are purchases made under them.",
  'Obligated': "Money NASA has formally committed to pay. It's legally reserved for these contracts, though not necessarily paid out yet. This adds up the money from every tracked action in the selected dates.",
  'col:Obligated': "Money NASA has formally committed to pay on this contract in the selected dates (not necessarily paid out yet). For umbrella contracts, the smaller line shows money committed through orders placed under it.",
  'order:Obligated': "Money NASA has formally committed to pay on this order, whether or not it's been paid out yet.",
  'Ceiling': "The most the contract could ever be worth if NASA used every option. It's a cap, not money spent; actual spending is often lower.",
  'Mods': "How many modifications (official changes) the contract has had, within any dates you've selected.",
  'Modifications': "Official changes to a contract after it's signed. Each one may add money, remove it, or just change dates, terms or paperwork.",
  'Latest action': "The most recent date the contract was changed or funded.",
  'First action': "The earliest action on record for the contract, usually the original award.",
  'Ends': "When the work is scheduled to end, including optional extensions NASA could still choose to use.",
  'Location': "Where the recipient company is based (its address on file), which isn't always where the work happens.",
  'Contract': "The contract's name. For orders under an umbrella contract, this is the order's own description.",
  'Obligations over time': "Money committed to these contracts, plotted by the date of each action. Cumulative shows the running total; by year / by month show what was added in each period.",
  'Where the money goes': "Circles sized by dollars obligated. Recipient = the company's address. Place of performance = where the work is actually done, like a factory or launch site.",

  // ---- Modifications ----
  'Net obligation': "Money added minus money removed. Removals (\"deobligations\") happen when work comes in under budget, gets cancelled, or funds move elsewhere.",
  'Largest single action': "The biggest single modification by dollars, whether it added or removed money.",
  'Funding actions': "Modifications that actually moved money. The rest change dates, terms or paperwork without adding or removing funds.",
  'Action date': "The date the action was signed.",
  'Mod': "The modification's ID. \"Base\" is the original award; later changes get numbers (like P00012) in order.",
  'Obligation': "Money this action added (+) or took back (−, a \"deobligation\"). $0 means a no-money change like a schedule or paperwork update.",
  'Description': "The contracting officer's own short note about the change. Often terse and full of acronyms.",
  'Seen by bot': "When this bot first spotted it. Government data lags, so this can be days or weeks after the action itself.",
  'Order': "Which order under this umbrella contract the action belongs to.",
  'Spending by modification date': "Net money added or removed by modifications, grouped by the date each was signed.",
  'Action types': "What kinds of changes were made, counted by type. Hover a bar for what each type means.",

  // ---- Notice filters ----
  'Notice type': "The stage of the buying process the notice is from: early market research, a request for bids, or an award announcement. Hover a type badge in the table for details.",
  'Office': "The NASA contracting office running the purchase, usually at a field center like Kennedy or Marshall.",
  'Performance state': "The state where the work will be done.",
  'Set-aside': "Whether competition is limited to certain kinds of businesses, such as small or veteran-owned firms. \"No set-aside\" means any company can compete.",
  'Posted from': "Only show notices posted to SAM.gov in this date range.",
  'Award ≥': "Only show notices listing an award amount of at least this much.",
  'Full notice text': "Search the full body of each notice, not just titles, numbers, offices and places. Finds more, but runs a bit slower.",
  'Open for responses': "Only show notices whose response deadline hasn't passed, meaning companies can still reply or bid.",

  // ---- Notice KPIs / table / charts ----
  'Notices': "How many SAM.gov notices match your filters. One purchase often has several notices over time (heads-up, request for bids, award).",
  'Award notices': "Notices announcing that a contract was actually awarded, and to whom.",
  'Award dollars announced': "The sum of dollar amounts listed in award notices. That's often the deal's total potential value, not money already committed.",
  'Locations': "How many distinct places appear on the map for these notices.",
  'Posted': "When the notice was posted to SAM.gov.",
  'Title': "The notice title. The smaller line underneath is the solicitation number NASA uses to track this purchase across all its notices.",
  'Type': "The kind of notice. Hover a badge for what it means.",
  'Performance': "Where the work will be done, if the notice says.",
  'Awardee': "The company that won, for award notices.",
  'Award': "The dollar value listed in the award notice. Often the total potential value, including options, rather than money spent.",
  'Responses due': "The deadline for companies to reply or submit bids. \"Open\" means the deadline hasn't passed yet.",
  'Notices posted per month': "How many notices NASA posted each month, stacked by notice type.",
  'Award dollars announced per month': "Total dollar amounts listed in award notices each month.",
  'Notice locations': "Place of performance = where the work will be done. Contracting office = the NASA office running the purchase. Circle size = number of notices.",

  // ---- Detail panel ----
  'Recipient location': "The recipient company's address on file.",
  'Place of performance': "Where the work is actually done, like a factory, test stand or launch site. Can differ from the company's headquarters.",
  'Awarding office': "The NASA office that signed the contract.",
  'Obligated (tracked mods)': "Money committed through the actions this bot has on record for this contract itself, not counting orders under it.",
  'Obligated in task orders': "Money committed through the individual orders placed under this umbrella contract.",
  'USAspending total obligation': "USAspending's own running total of money committed. It can differ from the tracked figure if older actions predate what the bot has on record.",
  'Outlays': "Money actually paid out to the contractor so far, as invoices are paid. Usually lags behind obligations.",
  'Ceiling (base + all options)': "The most the contract could ever be worth. \"Base\" is the guaranteed initial portion; \"options\" are extras (more units, more years) NASA can choose to buy later.",
  'Signed': "When the original contract was signed.",
  'Period of performance': "The window when work is scheduled to happen, running through the last possible option.",
  'Product / service': "The government's category for what's being bought (its Product and Service Code), such as space vehicles or R&D.",
  'NAICS': "Industry code for the kind of business doing the work. For example, 336414 is guided missile and space vehicle manufacturing.",
  'Tracking since': "When this bot started following the contract.",
  'Status': "Watched hourly: the bot checks for new changes every hour. Paused: no longer checked, usually because the contract is done.",
  'Spending history': "Left: the running total of money committed over time. Right: each individual action, with money removed shown below zero.",
  'Task / delivery orders': "Individual purchases made under this umbrella contract. Task orders buy services; delivery orders buy goods.",
  'Office location': "Where the contracting office is.",
  'Award amount': "The dollar value listed in the award notice. Often the deal's total potential value rather than money spent.",
  'Award date': "When the contract was awarded.",
  'Primary contact': "The NASA contracting staff member to contact about this notice.",
  'Secondary contact': "A backup NASA contact for this notice.",
};

/* USAspending modification action-type codes */
const ACTION_TIPS = {
  '': "The original award: the contract's first action, when it was signed.",
  A: "Additional work: new work beyond the original scope. It needs special justification because it wasn't openly competed.",
  B: "Supplemental agreement: NASA and the contractor both sign off on a change to work the contract already covers, such as new funding, price or schedule.",
  C: "Funding only: adds or removes money without changing the work. Common on big programs funded in chunks as NASA's budget comes through.",
  D: "Change order: NASA directs a change on its own authority, which contracts allow. The price is usually settled afterwards.",
  E: "Terminate for default: NASA ended the contract because the contractor failed to perform.",
  F: "Terminate for convenience: NASA ended all or part of the contract because it no longer needs the work, not because of contractor fault.",
  G: "Exercise an option: NASA chose to buy a pre-priced extra already written into the contract, like another year of service or more units.",
  H: "Definitize letter contract: turns a quick-start \"letter contract\" (work started before terms were final) into a fully priced contract.",
  J: "Novation: the contract moves to a different company, usually after a merger or acquisition.",
  K: "Closeout: final paperwork once all work is done and paid for.",
  L: "Definitize change order: settles the final price and terms of an earlier change order.",
  M: "Administrative: a paperwork update, such as contacts, accounting codes or clauses, with no change to the work.",
  N: "Cancellation: voids the action, usually to correct an error.",
  P: "Merger update: the contractor updated its status (such as company size) after a merger, without the contract changing hands.",
  R: "Re-representation: the contractor updated its status, such as whether it still counts as a small business.",
  S: "Contract number change: the contract was given a new ID number.",
  T: "Transfer: the contract moved to a different government office.",
  V: "Company name / ID change: the contractor's legal name or registration ID changed. The work is the same.",
  W: "Address change: the contractor's address on file changed.",
  X: "Terminate for cause: NASA ended a commercial-item contract because the contractor didn't meet its terms.",
  Y: "Add subcontracting plan: adds the contractor's plan for using small-business subcontractors.",
};

/* SAM.gov notice types */
const NOTICE_TYPE_TIPS = {
  'Special Notice': "General announcements: industry days, draft documents, events, or other news that doesn't fit another type.",
  'Combined Synopsis/Solicitation': "A short-form request for bids that announces the purchase and asks for offers in one step. Used for simpler buys.",
  'Solicitation': "A formal request for proposals or bids (RFP / RFQ). Companies submit offers by the deadline.",
  'Presolicitation': "A heads-up that a request for bids is coming, so companies can get ready.",
  'Sources Sought': "Market research: NASA asks which companies could do a job before deciding how to buy it. No contract yet.",
  'Award Notice': "Announces who won a contract and for how much.",
  'Justification': "Explains why NASA is buying without full competition, for example because only one company can do the job (\"sole source\").",
};

/* USAspending contract types (shown under the title in the detail panel) */
const CONTRACT_TYPE_TIPS = {
  'DEFINITIVE CONTRACT': "A standalone contract with set terms, price and scope.",
  'INDEFINITE DELIVERY / INDEFINITE QUANTITY': "IDIQ: an umbrella contract with a maximum value. NASA orders work as needed through task or delivery orders; CLPS lunar landers are bought this way.",
  'DELIVERY ORDER': "An individual order placed under an umbrella contract.",
  'TASK ORDER': "An individual order for services placed under an umbrella contract.",
  'BOA': "Basic Ordering Agreement: pre-negotiated terms and prices NASA can order against later. Not itself a promise to buy anything.",
  'BPA': "Blanket Purchase Agreement: a standing arrangement for repeat purchases at agreed prices.",
  'BPA CALL': "An individual purchase made under a Blanket Purchase Agreement.",
  'PURCHASE ORDER': "A simple one-off purchase, usually for smaller amounts.",
};

/* Set-aside codes */
const SETASIDE_TIPS = {
  SBA: "Only small businesses may compete.",
  SBP: "Part of the purchase is reserved for small businesses.",
  '8A': "Reserved for firms in the SBA's 8(a) program, which helps small businesses owned by socially and economically disadvantaged people.",
  '8AN': "Awarded directly, without competition, to one firm in the SBA's 8(a) program for disadvantaged small businesses.",
  HZC: "Reserved for small businesses in HUBZones (Historically Underutilized Business Zones).",
  HZS: "Awarded directly, without competition, to one HUBZone small business.",
  WOSB: "Reserved for women-owned small businesses.",
  WOSBSS: "Awarded directly, without competition, to one women-owned small business.",
  EDWOSB: "Reserved for economically disadvantaged women-owned small businesses.",
  SDVOSBC: "Reserved for service-disabled veteran-owned small businesses.",
  SDVOSBS: "Awarded directly, without competition, to one service-disabled veteran-owned small business.",
  NONE: "Open to any company, large or small.",
  LAS: "Reserved for businesses local to an area, typically one recovering from a disaster.",
  VSA: "Reserved for veteran-owned businesses.",
};

function tipEsc(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
/* ' data-tip="…"' for an explanation (or a GLOSSARY key); '' if nothing to say */
function tipAttr(keyOrText, literal) {
  const t = literal ? keyOrText : GLOSSARY[keyOrText];
  return t ? ` data-tip="${tipEsc(t)}"` : '';
}
/* Split text into lines for Chart.js tooltips, which don't wrap on their own */
function tipLines(text, width = 52) {
  const out = []; let line = '';
  for (const w of String(text || '').split(/\s+/)) {
    if (line && (line + ' ' + w).length > width) { out.push(line); line = w; } else line = line ? line + ' ' + w : w;
  }
  if (line) out.push(line);
  return out;
}

/* ---------- One shared floating tooltip ---------- */
(function () {
  let box = null, cur = null, touchPinned = false;
  function el() {
    if (!box) { box = document.createElement('div'); box.className = 'tipbox'; box.setAttribute('role', 'tooltip'); box.id = 'tipbox'; }
    return box;
  }
  function show(target) {
    const text = target.getAttribute('data-tip');
    if (!text) return;
    cur = target;
    const b = el();
    // A modal <dialog> sits in the top layer, so the tooltip must live inside it to appear above it
    const host = target.closest('dialog[open]') || document.body;
    if (b.parentNode !== host) host.appendChild(b);
    b.textContent = text;
    b.style.left = '0px'; b.style.top = '0px'; b.classList.add('on');
    target.setAttribute('aria-describedby', 'tipbox');
    const r = target.getBoundingClientRect(), w = b.offsetWidth, h = b.offsetHeight, vw = document.documentElement.clientWidth, gap = 8;
    let left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), vw - w - 8);
    let top = r.bottom + gap;
    if (top + h > window.innerHeight - 8 && r.top - gap - h > 8) top = r.top - gap - h;
    b.style.left = left + 'px'; b.style.top = top + 'px';
  }
  function hide() {
    if (cur) cur.removeAttribute('aria-describedby');
    cur = null; touchPinned = false;
    if (box) box.classList.remove('on');
  }
  document.addEventListener('pointerover', e => {
    if (e.pointerType === 'touch') return;
    const t = e.target.closest('[data-tip]');
    if (t && t !== cur) show(t); else if (!t && cur && !touchPinned) hide();
  });
  document.addEventListener('pointerout', e => {
    if (e.pointerType === 'touch' || touchPinned || !cur) return;
    if (!e.relatedTarget || !cur.contains(e.relatedTarget)) hide();
  });
  // Touch: tap a term to show its tip, tap anywhere else to dismiss
  document.addEventListener('pointerup', e => {
    if (e.pointerType !== 'touch') return;
    const t = e.target.closest('[data-tip]');
    if (t && t !== cur) { show(t); touchPinned = true; } else if (!t || t === cur) hide();
  });
  document.addEventListener('focusin', e => { const t = e.target.closest && e.target.closest('[data-tip]'); if (t) show(t); });
  document.addEventListener('focusout', e => { if (cur && e.target === cur) hide(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && cur) hide(); });
  window.addEventListener('scroll', () => { if (cur) hide(); }, true);
  window.addEventListener('resize', () => { if (cur) hide(); });
  // Elements re-rendered out from under an open tip
  new MutationObserver(() => { if (cur && !cur.isConnected) hide(); }).observe(document.documentElement, { childList: true, subtree: true });
})();

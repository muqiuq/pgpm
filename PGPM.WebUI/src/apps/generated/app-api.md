## How an app runs
- One JavaScript file (ES2023, QuickJS): no imports, DOM, network or Intl. An app has a mode, run (the default) or live.
- Writes are proposals: the user sees them field by field and applies them (an app with the Write flag only). Save new without asking saves creates at once, with one Undo.
- Limits: 10 s per run, or per step of a live app (settings), 2 MiB of screen, 5,000 table rows, 500 points per chart (2,000 for a scatter), 1,000 proposals, 500 console lines.
- An element is left out with an error at its line when its parameters are wrong; an unknown settings key throws at its line.
- Colours are names: tones neutral|info|success|warn|danger; series c0…c9. Formats (format: on elements, columns and charts): number | integer | decimal | percent | money | compact | date | datetime | month | days | hours – a percent is a fraction (0.42 is 42 %), money takes 'money:EUR'.
- console.log goes to the Output.

### Run apps (mode: run)
- Run from top to bottom on every event: read pgpm.data and pgpm.inputs, build rows, call pgpm.ui([...]) once. No timers.
- It runs when opened, when an input changes, when the data changes (live), and when something is pressed. pgpm.trigger says which; only a press may write, download or ask the AI (pgpm.create/update/…, pgpm.download, pgpm.ai).

### Live apps (mode: live)
- A session that stays open while the app is shown: the top level runs once – keep state in top-level variables, register handlers and timers, and draw with pgpm.render(() => [...]), which the session calls again after every step.
- A step is everything that runs for one event: a press, an input, a timer, a data change (pgpm.data is the new data; render shows it), an answer arriving. Handlers may be async: each await of something outside (ev.ai, ev.confirm, pgpm.sleep) ends a step, and the screen shows what render returns then – progress as it happens.
- Only a press’s ev may write, download, ask the AI or confirm: pgpm.on('save', async (ev) => { … ev.update(id, patch) … }). Its abilities end when the handler’s promise settles – await inside it. Timers, inputs without onChange and data changes read and redraw, nothing more.
- Timers: pgpm.every(ms, fn), pgpm.after(ms, fn), await pgpm.sleep(ms) – at least 1,000 ms, at most 20; paused while the app is hidden unless it runs in the background (settings).
- A handler that throws shows its error at its line, and the session goes on; an error at the top level ends it. A new version of the code starts a new session.
- Use a live app for what changes by itself (ticking, countdowns, refreshing), waits mid-flow (a confirmation, a streamed answer, a dialogue with the AI), or keeps state across interactions; otherwise a run app.

### Storage (pgpm.shared, pgpm.mine)
- An app keeps its own data as JSON entries in named collections: pgpm.shared('votes') is shared by every user of the app, pgpm.mine('prefs') is only this user's. Entries survive runs, sessions and devices, and work offline (they sync).
- Reads see a snapshot taken when the run (or step) began, plus the run’s own writes. Others’ changes arrive as a data change: a run app runs again, a live app gets a data step and render shows them.
- Writing: pgpm.mine in any run or step; pgpm.shared only in a press (a run app's pgpm.on handler; a live app writes through ev.shared('votes')), so opening an app never changes what others see. A run app's writes are saved only if the run ends without an error.
- For what many users write – votes, comments, check-ins, sign-ups – use add(value): each entry gets a new key and nobody conflicts. set(key, value) on a shared key is compare-and-set: if someone changed it since the run read it, the write is refused and the user is told; pgpm.conflicts lists those in the next run. Keep one entry per user or per thing, never one big shared document everybody rewrites.
- Values are JSON only (no Date: store an ISO string; no functions, Map, Set, NaN). Limits: an entry 64 KB; shared 10,000 entries and 8 MB per app; mine 2,000 entries and 2 MB per user; 50 collections; 1,000 writes per run. Put a version in values whose shape may change, and read old shapes.
- The guard: an app that reads PGPM data (any dataset but catalogue and me) writes shared entries only with its Write flag, and only for users with Apps that write: Use – otherwise its shared writes throw with that reason. Polls, checklists and team notes that read only catalogue/me need nothing.
- pgpm.keep(name, value) is for a screen’s small state (16 KB); pgpm.mine is for data the app owns.

## pgpm
- (run apps) pgpm.ui([elements]): the screen, called once per run with the elements in order (null/false entries are skipped).
- (live apps) pgpm.ui([elements]): sets the screen by hand; a live app draws with pgpm.render() instead, which the session calls after every step.
- (run apps) pgpm.on(name, handler): what a press does – a button, a canvas or chart click, a table row action, an input with onChange. The handler gets { inputs, button, point }; writes, downloads and pgpm.ai work only here.
- (live apps) pgpm.on(name, async (ev) => { … }): what a press does – a button, a canvas or chart click, a table row action, an input with onChange. The handler gets the press's ev, the only way to propose changes, download, ask the AI or confirm; its abilities end when the handler's promise settles, so await inside it. Reserved names: pgpm.on('data' | 'input' | 'visible' | 'hidden' | 'stop', fn) – the data changed, an input without onChange changed (fn gets its name), the app was shown or hidden, the session ends (1 s at most).
- pgpm.inputs: the inputs’ values by name (what the user typed or chose; a default until then), and what pgpm.keep() kept.
- (run apps) pgpm.pressed: the name of what was pressed in a press run ('run', a button, a click's onClick); null otherwise.
- (run apps) pgpm.point: a click on a canvas ({ canvas, x, y, region }) or a chart ({ chart, series, label, value, id }).
- (run apps) pgpm.trigger: why the app runs – 'open' (opened, code saved), 'input' (an input changed), 'data' (the data changed), 'press'. Only 'press' may write.
- (live apps) pgpm.trigger: what started the step that runs now – 'open', 'press', 'input', 'data', 'timer', 'reply' (an answer arrived), 'visible', 'hidden', 'online', 'stop'.
- pgpm.changed: the input whose change started this run.
- (run apps) pgpm.row: the table row a press came from (onRow, a row action).
- (run apps) pgpm.selection: the rows ticked in a table with select: 'many', in the press that follows.
- pgpm.context: { type, id } when the app was opened from an item (Open with); null otherwise.
- pgpm.permissions: { write, saveNew, delete, ai } – the app’s flags, which only a person sets.
- pgpm.online: whether the device is online.
- pgpm.data.<dataset>: the rows of the datasets the app reads (its datasets setting names them); reading one it doesn’t name stops the run with a clear error.
- pgpm.catalogue: { types, statuses, sections, fields, templates, reportTypes, roles } as the user sees them – always there.
- pgpm.me: { userId, personId, name, groups, rights, clearance } – always there.
- pgpm.get(id): a row of the datasets read, by id; pgpm.get(object, 'a.b.c'): a value by path (null on the way stays null).
- pgpm.links(id): the links from an item, worded from its side: [{ to, kind, label }] (needs the links dataset).
- pgpm.today: today in the user’s time zone, YYYY-MM-DD (QuickJS’s clock is UTC: use this, not new Date()).
- pgpm.now: now, ISO 8601.
- pgpm.timeZone: the user’s time zone (Europe/Zurich).
- pgpm.language: the user’s language (de-CH).
- pgpm.format.number/money/percent/date/duration(value, settings?): text as the elements format it, in the user’s language (QuickJS has no Intl).
- pgpm.groupBy(rows, key): { [key]: rows } – key a path ('status.name') or a function.
- pgpm.countBy(rows, key): [{ label, value }] for a chart – how many of each key, the most first; empty keys as '(none)'.
- pgpm.sum(rows, key?): the sum (null and non-numbers skipped).
- pgpm.avg(rows, key?): the average, or null.
- pgpm.min(rows, key?): the smallest value, or null.
- pgpm.max(rows, key?): the largest value, or null.
- pgpm.unique(rows, key?): the distinct values, in order of appearance.
- pgpm.sortBy(rows, key, 'asc' | 'desc'?): a sorted copy.
- pgpm.daysBetween(from, to): days from one YYYY-MM-DD to another (negative when to is earlier).
- pgpm.addDays(day, n): YYYY-MM-DD n days later.
- pgpm.startOfWeek(day): the Monday of its week.
- pgpm.startOfMonth(day): the first of its month.
- (run apps) pgpm.create(type, fields): proposes a new object – note, idea, lead, project ({ title, description, status, statusLine, fields: { key: value } }), report ({ item, type, title, short, date }), milestone ({ item, title, due, kind }); returns a provisional id ('new:1') for update/link in the same press.
- (run apps) pgpm.update(id, patch): proposes a change – an item ({ title, description, status, statusLine, fields: { key: value } }), a milestone ({ title, due, done }), a criterion ({ state: open|done|na, note }), a report ({ reviewed, reviewNote }).
- (run apps) pgpm.delete(id): proposes deleting an item, milestone or report (to the Trash; needs the Delete flag).
- (run apps) pgpm.link(from, to, kind?): proposes a link – kind 'contributes_to' | 'learning_of' | 'depends_on' | 'related' (default).
- (run apps) pgpm.unlink(from, to, kind?): proposes removing a link (needs the Delete flag).
- (run apps) pgpm.download(name, content, { mime }?): offers a file from this press (CSV, JSON, text; at most 10 files, 16 MiB).
- (run apps) pgpm.ai(prompt, { system, model, maxTokens }?): asks the AI in a press of an app with the AI flag, for users with AI: Use; returns { ok, text, error } and never throws (at most 10 per run).
- pgpm.drawing(width, height): a recorded Canvas 2D drawing for pgpm.canvas() – rect, path, arc, text, transforms; colours by theme name.
- pgpm.mode: 'run' (the app runs once per event) or 'live' (a session that stays open while the app is shown).
- (live apps) pgpm.render(() => [elements]): how a live app draws – the session calls it after every step (opening, presses, inputs, timers, data changes, answers) and shows what it returns; keep the state in top-level variables and let render read it.
- (live apps) pgpm.every(ms, fn): calls fn every ms milliseconds while the app is shown (at least 1,000; at most 20 timers); returns an id for pgpm.cancel. A timer reads and redraws – it never writes or asks the AI.
- (live apps) pgpm.after(ms, fn): calls fn once, ms milliseconds from now (at least 1,000); returns an id for pgpm.cancel.
- (live apps) await pgpm.sleep(ms): waits ms milliseconds (at least 1,000) – inside a handler, between steps of a flow.
- (live apps) pgpm.cancel(id): stops a timer of pgpm.every or pgpm.after; false when it had ended.
- (live apps) pgpm.notify(text): a short notice on the user’s screen and a dot on the app (at most one a minute) – for a live app that runs in the background.
- (run apps) pgpm.shared('votes'): a collection of JSON entries all users of the app share – get(key), has(key), keys(), values(), entries() ([{ key, value, by, at }]), size; set(key, value), add(value) → a new key, delete(key). Reads work in every run and see the run's own writes; writes only in a press, and saved only when the run ends well. Two users who set the same key at once conflict (the later one is refused, see pgpm.conflicts); add() never conflicts – use it for what many users write (votes, comments). pgpm.shared.collections(), pgpm.shared.usage ({ entries, bytes, maxEntries: 10000, maxBytes: 8 MB }). An app that reads PGPM data (any dataset but catalogue and me) writes shared entries only with its Write flag, for users with Apps that write: Use.
- (live apps) pgpm.shared('votes'): the collections all users of the app share, to read (as in a run app: get, has, keys, values, entries, size, collections(), usage); written only in a press, through ev.shared('votes').set/add/delete. Changes by others arrive as a data step (render shows them).
- pgpm.mine('prefs'): a collection only this user has in this app, as pgpm.shared, written in any run (or any step of a live app): get, set, add, delete, … (2,000 entries, 2 MB per user). For data the app owns – a user's filters, drafts, follow-ups; pgpm.keep is for a screen's small state.
- pgpm.conflicts: the shared entries this user set that someone else had changed first, so theirs stayed – [{ collection, key, yours, theirs, by, at }]; handed to the next run once, to merge or to say so.
- (live apps) pgpm.session: { startedAt, steps, engine } – when the session started, how many steps it has run, and the engine ('jspi', 'asyncify').

## ev (a live app’s press)
- ev.button: what was pressed – a button's name, a click's onClick, a row action, an input's onChange.
- ev.point: a click on a canvas or a chart, as pgpm.point is in a run app.
- ev.row: the table row the press came from.
- ev.selection: the rows ticked in a table with select: 'many'.
- ev.changed: the input whose onChange made this press.
- ev.inputs: the inputs’ values as the press found them.
- ev.create(type, fields): proposes a new object, as pgpm.create does in a run app (the Write flag); its provisional id.
- ev.update(id, patch): proposes a change, as pgpm.update does in a run app.
- ev.delete(id): proposes a deletion (the Delete flag).
- ev.link(from, to, kind?): proposes a link.
- ev.unlink(from, to, kind?): proposes removing a link (the Delete flag).
- ev.download(name, content, { mime }?): offers a file from this press (at most 10, 16 MiB).
- ev.ai.ask(prompt, { system, model, maxTokens }?) or ev.ai.ask({ messages: [{ role: 'user' | 'assistant', text }], system?, model?, maxTokens? }): a promise of { ok, text, error } – never rejected (the AI flag, AI: Use; 10 per press). ev.ai.stream(the same): the answer as it is written – for await (const part of answer) { … }, then answer.ok, answer.text, answer.error.
- ev.shared('votes'): the shared collection, to write in this press – set(key, value), add(value) → a new key, delete(key), and the reads of pgpm.shared; saved when the step ends. add() never conflicts.
- await ev.confirm(text, { ok, cancel, danger }?): asks the user to confirm; true or false.

## Layout
- pgpm.columns(children, { spans, gap, align }): elements side by side in 12 columns, wrapping; spans [6, 6] (or a child's own span) gives each its width, equal by default; on a narrow screen they stack; gap 'small' | 'large', align 'top' | 'center' | 'stretch'
- pgpm.card(title, children, { subtitle, span, actions, tone, fullscreen }): a panel with a title around its children; subtitle; span (1–12) inside columns; actions [{ name, label }] are buttons in its corner (presses); ⋯ has Full screen (fullscreen: false leaves it out); tone colours its edge
- pgpm.section(title, children, { subtitle, span }): a heading and its children below it, without a panel; subtitle; span inside columns
- pgpm.tabs(name, tabs, { span }): tabs [{ label, children }], one shown at a time; the tab chosen is kept for the user under name (a change runs nothing)
- pgpm.accordion(name, items, { span }): parts [{ label, children, open }] that fold open and shut; what is open is kept for the user under name

## Content
- pgpm.heading(text): a heading
- pgpm.text(text): a paragraph; its line breaks are kept
- pgpm.markdown(text): Markdown, as PGPM's texts have it; a link to a PGPM path opens in place
- pgpm.divider(): a line across
- pgpm.value(label, value): a result: a label and its value
- pgpm.table(rows, columns, { title, sort, pageSize, search, group, totals, stickyHeader, frozenColumns, select, onRow, link, actions, empty }): a table: rows of objects (or of lists) and its columns – keys or paths ('status.name'), or { key, label, format, width, align, link, cell: text|badge|progress|sparkline|person|date-relative|item, tone: { key, map } }; settings: sort ('-value'), pageSize (25), search: true, group (a key), totals { key: 'sum'|'avg'|'count' }, stickyHeader, frozenColumns, select: 'many' (pgpm.selection in the next press), onRow (a press with pgpm.row), link (a key with a path), actions [{ name, label }] per row, title; Download CSV; at most 5,000 rows
- pgpm.list(items): a list of items
- pgpm.stat({ label, value, format, unit, delta, deltaFormat, tone, trend, hint, link, span }): a KPI tile: pgpm.stat({ label, value, format, unit, delta (the change, shown with an arrow), deltaFormat, tone, trend: [numbers] (a sparkline), hint, link (a PGPM path), span })
- pgpm.progress(label, value, { max, format, tone }): a progress bar: value of max (default 100), its share written beside it; format writes value and max; tone
- pgpm.progressRing(label, value, { max, format, tone }): a ring filled to value of max (default 100), the share in its middle; format, tone
- pgpm.meters(items, { format }): several progress bars in a list: items [{ label, value, max, tone }]; format
- pgpm.callout(text, { title, tone }): a box that stands out: text (Markdown), title, tone (info by default; warn and danger for what needs attention)
- pgpm.badge(text, tone): a small label in a colour of meaning: pgpm.badge('Late', 'danger')
- pgpm.tagList(list, { tone }): small labels in a row: list of texts; tone
- pgpm.linkTo(label, to): a link: to a PGPM path ('/projects/…', a row's url) opens in place; an https URL shows its host and opens in a new tab
- pgpm.itemCard(item, { fields, span }): an item's card as PGPM draws it (key, type, status, title, owner, status line), opening the item: item is a row of pgpm.data.items, or its id; fields ['fields.budget'] adds values
- pgpm.itemCards(items, { fields, max }): item cards in a grid: items, rows of pgpm.data.items (or ids); max (default 24) shown, then a count of the rest; fields
- pgpm.personChip(person, { role }): a person's chip (initials, name, and role): person is a row of pgpm.data.persons, { name }, or an id
- pgpm.avatars(people, { max }): people as overlapping initials, their names in the tooltip: people are rows, names or ids; max (default 8) then +n
- pgpm.image(file, { height, alt }): a picture from the device's files: file is a file's id (an item's cover, an attachment); height in px (default 160); alt
- pgpm.activity(entries, { max }): a feed, newest first as given: entries [{ at (a date or time), who, what, link }]; max (default 20) then a count
- pgpm.empty(text): what a part shows when there is nothing: pgpm.empty('No late milestones.')
- pgpm.spacer({ size }): room between elements: size 'small' | 'normal' | 'large'

## Charts
- pgpm.pieChart(title, data, { subtitle, unit, format, tone, x, y, series, stacked, marks, onClick, link, height }): a pie with a legend of shares; data [{ label, value }], values 0 or more, at most 500. Settings: x (the label key, default label), y (the value key, or a list), series [{ key, label, tone, type, axis }], format, unit, tone, marks [{ y, label }], link, onClick, subtitle, height.
- pgpm.barChart(title, data, { subtitle, unit, format, tone, x, y, series, stacked, marks, onClick, link, height }): bars across, one per row, longest values furthest; grouped or stacked (stacked: true or 'percent') with several series; a value may be less than 0. Settings: x (the label key, default label), y (the value key, or a list), series [{ key, label, tone, type, axis }], format, unit, tone, marks [{ y, label }], link, onClick, subtitle, height.
- pgpm.lineChart(title, data, { subtitle, unit, format, tone, x, y, series, stacked, marks, onClick, link, height }): a line through the values in their order, such as months; several series as several lines. Settings: x (the label key, default label), y (the value key, or a list), series [{ key, label, tone, type, axis }], format, unit, tone, marks [{ y, label }], link, onClick, subtitle, height.
- pgpm.columnChart(title, data, { subtitle, unit, format, tone, x, y, series, stacked, marks, onClick, link, height }): columns up, one per row (grouped, stacked or 100 % with several series; negatives below 0). Settings: x (the label key, default label), y (the value key, or a list), series [{ key, label, tone, type, axis }], format, unit, tone, marks [{ y, label }], link, onClick, subtitle, height.
- pgpm.areaChart(title, data, { subtitle, unit, format, tone, x, y, series, stacked, marks, onClick, link, height }): a filled line per series over the categories, stacked: true stacks them. Settings: x (the label key, default label), y (the value key, or a list), series [{ key, label, tone, type, axis }], format, unit, tone, marks [{ y, label }], link, onClick, subtitle, height.
- pgpm.comboChart(title, data, { subtitle, unit, format, tone, x, y, series, stacked, marks, onClick, link, height, rightFormat }): columns and a line together, on two axes: series [{ key: 'count', type: 'bar' }, { key: 'rate', type: 'line', axis: 'right' }]; rightFormat writes the right axis. Settings: x (the label key, default label), y (the value key, or a list), series [{ key, label, tone, type, axis }], format, unit, tone, marks [{ y, label }], link, onClick, subtitle, height.
- pgpm.donut(title, data, { subtitle, unit, format, tone, x, y, series, stacked, marks, onClick, link, height, center }): a ring of parts of a whole, at most 6 parts reads well; center writes text in the middle (default the total). Settings: x (the label key, default label), y (the value key, or a list), series [{ key, label, tone, type, axis }], format, unit, tone, marks [{ y, label }], link, onClick, subtitle, height.
- pgpm.rankedBars(title, data, { subtitle, unit, format, tone, x, y, series, stacked, marks, onClick, link, height, top }): the top rows as bars across, largest first; top (default 10) of them, the rest summed as Other. Settings: x (the label key, default label), y (the value key, or a list), series [{ key, label, tone, type, axis }], format, unit, tone, marks [{ y, label }], link, onClick, subtitle, height.
- pgpm.funnel(title, data, { subtitle, unit, format, tone, x, y, series, stacked, marks, onClick, link, height }): stages that narrow, in their order, each with its share of the stage before. Settings: x (the label key, default label), y (the value key, or a list), series [{ key, label, tone, type, axis }], format, unit, tone, marks [{ y, label }], link, onClick, subtitle, height.
- pgpm.waterfall(title, data, { subtitle, unit, format, tone, x, y, series, stacked, marks, onClick, link, height }): how a total is made up: each row's value adds to (or takes from) the running total; a row with total: true is a total bar from 0. Settings: x (the label key, default label), y (the value key, or a list), series [{ key, label, tone, type, axis }], format, unit, tone, marks [{ y, label }], link, onClick, subtitle, height.
- pgpm.radar(title, data, { subtitle, unit, format, tone, x, y, series, stacked, marks, onClick, link, height, max }): several ratings at once: a row per axis (its label at x), a polygon per series; max is the edge (default the largest value). Settings: x (the label key, default label), y (the value key, or a list), series [{ key, label, tone, type, axis }], format, unit, tone, marks [{ y, label }], link, onClick, subtitle, height. max.
- pgpm.scatter(title, data, { subtitle, x, y, size, label, group, tone, quadrants, trend, labels, xLabel, yLabel, xFormat, yFormat, marks, onClick, link }): two scores against each other, a point per row: x and y name the numbers, label the text beside a point, group its colour; quadrants { x, y, labels: { tl, tr, bl, br } } splits it like the matrix map, trend: true draws the trend line; xLabel, yLabel, xFormat, yFormat; at most 2000 points.
- pgpm.bubble(title, data, { subtitle, x, y, size, label, group, tone, quadrants, trend, labels, xLabel, yLabel, xFormat, yFormat, marks, onClick, link }): a scatter whose point sizes are a third value (size names it); the same settings as scatter; at most 2000 points.
- pgpm.sparkline(values, { label, tone, y, format }): a trend in little space, no axes: values a list of numbers (or rows with y naming the number); label names it for a screen reader.
- pgpm.histogram(title, values, { subtitle, bins, y, format, unit, tone, marks }): how numbers are spread: values a list of numbers (or rows with y naming the number), grouped in bins (bins: their number, default about √n); format, unit, tone, marks.
- pgpm.boxPlot(title, groups, { subtitle, format, unit }): distributions side by side: groups [{ label, values: [numbers] }]; a box from the first to the third quartile, the median, whiskers, outliers; format.
- pgpm.heatmap(title, data, { subtitle, x, y, value, format, unit }): a value per pair of categories: data [{ x, y, value }] (or keys named by x, y and value); a cell coloured by its value; format.
- pgpm.calendarHeatmap(title, data, { subtitle, x, value, from, to, format, unit }): activity per day: data [{ date: 'YYYY-MM-DD', value }] (or keys named by x and value); weeks across, Monday first; from and to (default the data's days, at most a year).
- pgpm.gantt(title, data, { subtitle, from, to, today, onClick, link }): a plan: data [{ id, label, start, end, kind: 'task' | 'milestone' | 'gate', group, tone, done, dependsOn: [ids], url }] with days as YYYY-MM-DD (a milestone or gate needs only start); today's rule (today: false leaves it out), dependency arrows; from, to, link, onClick.
- pgpm.timeline(title, data, { subtitle, from, to, today, onClick, link }): what happened when: data [{ date: 'YYYY-MM-DD', label, detail, tone, id, url }] as dots on a line of days; from, to, today, link, onClick.
- pgpm.gauge(title, value, { subtitle, min, max, target, bands, format, unit, tone }): one value on a half ring from min (default 0) to max (default 100), coloured bands [{ to, tone }], target as a tick; format, tone.
- pgpm.bullet(title, value, { subtitle, min, max, target, bands, format, unit, tone }): one value as a bar against its target and its bands [{ to, tone }], from min (default 0) to max (default the larger of value and target); format, tone.
- pgpm.treemap(title, data, { subtitle, unit, format, tone, x, y, series, stacked, marks, onClick, link, height, group }): value by part: a rectangle per row as large as its value (y, default value), labelled at x (default label), coloured by group (a key); format, link, onClick.
- pgpm.sankey(title, data, { subtitle, format, unit }): flows: data [{ from, to, value }] between named nodes, in columns by their longest path (a cycle is left out); format, unit.
- pgpm.network(title, nodes, edges, { subtitle, onClick, link }): nodes [{ id, label, group, tone, size, url }] and edges [{ from, to, label }] in a force layout; link, onClick.

## Inputs (each change runs the app again; settings runs: false opts out, onChange: name makes it a press)
- pgpm.textInput(name, label, { default, required, runs, onChange }): a string
- pgpm.textarea(name, label, { default, required, runs, onChange }): a string, of several lines
- pgpm.number(name, label, { default, required, min, max, step, runs, onChange }): a number, or null
- pgpm.checkbox(name, label, { default, required, runs, onChange }): true or false; required, it must be ticked
- pgpm.select(name, label, options, { default, required, runs, onChange }): the option chosen, or null
- pgpm.radio(name, label, options, { default, required, runs, onChange }): the option chosen, or null
- pgpm.date(name, label, { default, required, runs, onChange }): YYYY-MM-DD, or null; default may be 'today' or 'yesterday'
- pgpm.month(name, label, { default, required, runs, onChange }): YYYY-MM, or null; default may be 'current' or 'previous'
- pgpm.object(name, label, type, { default, required, runs, onChange }): the id of the row chosen, or null; type one of note, idea, lead, project, initiative, item, milestone, report, person, map, searched on the device
- pgpm.file(name, label, { accept, required, multiple, as, encoding, runs, onChange }): the file chosen on the screen, held in memory only: as text { name, mime, size, encoding, text }, with as: 'base64' { name, mime, size, base64 }; null with none chosen, and with multiple a list, [] with none; accept as '.json,.csv' or 'text/*'; encoding 'auto' (UTF-8, else Windows-1252), 'utf-8' or 'windows-1252'
- pgpm.multiSelect(name, label, options, { default, required, runs, onChange }): a list of the options chosen ([] for none); default a list of options
- pgpm.segmented(name, label, options, { default, required, runs, onChange }): one of a few options as buttons side by side (a view switch); the option chosen, or null
- pgpm.toggle(name, label, { default, runs, onChange }): a switch: true or false
- pgpm.slider(name, label, { min, max, step, default, range, format, runs, onChange }): a number on a slider from min (0) to max (100) in steps (1); with range: true two handles and [low, high]; format writes it
- pgpm.dateRange(name, label, { default, presets, required, runs, onChange }): { from, to } as days (YYYY-MM-DD), or null; presets offered (7d, 30d, 90d, month, quarter, year, lastMonth, lastQuarter, lastYear; default 7d, 30d, quarter, year); default a preset or { from, to }
- pgpm.time(name, label, { default, required, runs, onChange }): HH:MM, or null
- pgpm.datetime(name, label, { default, required, runs, onChange }): YYYY-MM-DDTHH:MM in the user's time, or null
- pgpm.search(name, label, { default, placeholder, runs, onChange }): a search box: its text, the app running again 300 ms after typing stops
- pgpm.rating(name, label, { default, required, na, runs, onChange }): PGPM's rating 0–5: a number, 'na' (with na: true), or null
- pgpm.person(name, label, { default, required, runs, onChange }): a person's id, or null: searched among the persons on the device
- pgpm.item(name, label, { types, items, multiple, default, required, runs, onChange }): an item's id (with multiple: true, a list), or null: searched among the items of types ['project'] on the device, or among items, the rows the code passes (filtered as it likes)
- pgpm.tags(name, label, { default, suggestions, required, runs, onChange }): a list of words typed or picked from suggestions; [] for none
- pgpm.form(name, { item, fields, submit, label }): an item's fields to edit with PGPM's own widgets (ratings, selects, persons, dates …): settings { item: its id, fields: [keys] (1–30), submit ('Save'), label }. Fields the user may not edit show read-only. Save is a press named like the form, with pgpm.inputs[name] = { item, patch: { fields: { key: value } } } holding what changed; its handler proposes it – pgpm.on(name, ({ inputs }) => pgpm.update(inputs[name].item, inputs[name].patch)). Editing runs nothing; a form's change is always a proposal

## Buttons
- pgpm.button(name, label, { style }): a press: runs the handler pgpm.on(name, …); style 'primary' or 'danger'

## Drawing
- pgpm.canvas(name, drawing, { alt, onClick }): a drawing pgpm.drawing() made, at its size and smaller on a narrow screen; alt says what it shows; with onClick, a click runs that handler with point { canvas, x, y, region }

## Kept values
- pgpm.keep(name, value): nothing on the screen: value, anything JSON holds up to 16 KiB, is pgpm.inputs[name] on the next run; a run that fails keeps the values before it

## Datasets (pgpm.data.<name>; an app names the ones it reads)
- items: one per note, idea, lead, project, initiative the user may see: { id, key ('P-0012'), type, title, url, description, status { id, name, category: open|active|closed }, statusLine, owner { id, name }, template { id, name }, access, createdAt, updatedAt, closedAt, origin { id, key, title }, lead { organisation, value, currency, probability, decisionDate, nextAction, nextActionDue, source } (leads), fields { <key>: value } } – values as typed: numbers, dates YYYY-MM-DD, select labels, person names; scores computed; fields of sections the user can't see are absent
- milestones: { id, item { id, key, type, title }, title, kind: milestone|gate, isGate, due, status, done, doneAt, decision, dod { done, total }, url }
- reports: { id, item { … }, type { id, name }, title, short, date, needsAttention, reviewed, reviewedAt, author { id, name }, level, createdAt, url }
- requests: { id, item { … }, section { id, name }, from { id, name }, to { id, name }, state: open|submitted|cancelled, dueOn, createdAt, doneAt, url }
- assignments: { id, item { … } | null, milestone { id, title } | null, person { id, name }, role { id, name } | null }
- links: { id, from { id, key, type, title }, to { … }, kind: contributes_to|learning_of|depends_on|related }
- maps: { id, name, kind: canvas|matrix, isTemplate, elements (count), items (ids on it), url }
- persons: { id, name, email, department, isExternal } – only the persons on the user’s device
- history: online, History: View – item changes of the last 90 days: { at, user { id, name }, source, action: create|update|delete|restore, item { id, key, type, title }, changes { status|title|statusLine|owner: { old, new } } }
- audit: online, Audit log: View – { at, event, label, actor, user, summary, subjectType, subject } (90 days)
- mcpLog: online, MCP: View – { at, user, method, tool, kind, outcome, durationMs, client } (90 days)
- aiUsage: online, AI: View – { day, purpose, model, user, requests, cost } (90 days)
- directory: online, Persons: View – every person: { id, name, email, department, isExternal, active }
- system: online, System: View – the background tasks: { task, at, summary }

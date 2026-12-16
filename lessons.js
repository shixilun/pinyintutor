// A single clickable syllable button: always plays `syllable` when clicked,
// regardless of what it's currently displaying. Its face shows either the
// syllable text or a generic speaker icon — the icon mode exists so a grid
// of these can be tested/laid out without depending on real lesson content
// naming a specific syllable to look at. A `label`, if given, is shown in
// place of the syllable text. `square` makes the button 44px wide instead
// of 112px — room for about 3 characters, meant for short labels like a
// single initial.
//
// `ruby` puts a ruby line centered above the button: the syllable as
// initial + final, the final spelled as it is with no initial and
// carrying the tone mark (zhé → zh + é, shùn → sh + wèn), or just the
// final when there's no initial (ā). With `eg` too, the final is a
// clickable <egpy>. The element returned is then the button and its ruby
// line together. The syllable must pass rubyParts() first.
function createListenButton(syllable, {
  showIcon = false, label = null, square = false, ruby = false, eg = false,
} = {}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = square ? 'listen-btn listen-btn-square' : 'listen-btn';
  button.title = 'click to hear';
  button.addEventListener('click', () => playSyllable(syllable));

  function setShowIcon(next) {
    if (next) {
      button.textContent = '🔊';
      button.setAttribute('aria-label', `play ${syllable}`);
    } else {
      button.textContent = label ?? syllable;
      button.removeAttribute('aria-label');
    }
  }

  setShowIcon(showIcon);

  if (!ruby) return { element: button, setShowIcon };

  const { initial, final } = rubyParts(syllable);
  const line = document.createElement('div');
  line.className = 'py listen-ruby-line';
  if (initial) line.append(`${initial} + `);
  if (eg) {
    const egpy = document.createElement('egpy');
    egpy.textContent = final;
    line.append(egpy);
    hydrateEgPy(egpy);
  } else {
    line.append(final);
  }
  const element = document.createElement('div');
  element.className = 'listen-ruby';
  element.append(line, button);
  return { element, setShowIcon };
}

// Splits a toned syllable into the initial and the toned final shown on
// a ruby line: zhé → zh + é, zhū → zh + wū, shùn → sh + wèn (the final
// spelled as it is with no initial). Returns { initial, final }, or
// { error } for a syllable a ruby line can't show. -i finals (zhī, zì)
// aren't supported yet: the -i has nowhere to put a tone mark, and no
// <egpy> could play it.
function rubyParts(syllable) {
  const [rawsyl, tone] = splittone(syllable);
  if (tone === 0) return { error: `${syllable} needs a tone mark for a ruby line` };
  if (parse(rawsyl) !== '') return { error: `${syllable} isn't a syllable` };
  const [initial, final] = splitrawsyl(rawsyl);
  if (final === '(-i)') return { error: `ruby lines can't show -i finals yet (${syllable})` };
  return { initial, final: addtone(final, tone) };
}

// The first syllable a ruby line can't show, as a tag error message, or
// null if every one is fine.
function rubyError(syllables) {
  for (const syllable of syllables) {
    const { error } = rubyParts(syllable);
    if (error) return error;
  }
  return null;
}

// A rectangular array of listen buttons. Wraps automatically based on
// container width — sized so 4 land per row in a ~300px-wide panel, but
// makes no assumption about exactly how many columns there are.
function createListenGrid(syllables, options = {}) {
  const element = document.createElement('div');
  element.className = 'listen-grid';

  const buttons = syllables.map((syl) => createListenButton(syl, options));
  buttons.forEach((b) => element.appendChild(b.element));

  function setShowIcon(next) {
    buttons.forEach((b) => b.setShowIcon(next));
  }

  return { element, buttons, setShowIcon };
}

// One row per toneless syllable, each row holding its 4 tones — unlike
// createListenGrid, the grouping is guaranteed by structure (one row per
// entry in `lettersList`), not by however a flat list happens to wrap at
// the container's current width.
function createToneRows(rawsylList, options = {}) {
  const element = document.createElement('div');
  element.className = 'tone-rows';

  const rows = rawsylList.map((rawsyl) => {
    const toned = [1, 2, 3, 4].map((tone) => addtone(rawsyl, tone));
    const row = createListenGrid(toned, options);
    element.appendChild(row.element);
    return row;
  });

  function setShowIcon(next) {
    rows.forEach((row) => row.setShowIcon(next));
  }

  return { element, rows, setShowIcon };
}

// A quiz's answer entry keeps focus whatever in the quiz is clicked: a
// mouse press anywhere but the entry itself doesn't take focus, and any
// button, even one reached with Tab, hands focus back to the entry once
// it's clicked. So the learner can always just keep typing.
function keepEntryFocus(element, player) {
  element.addEventListener('mousedown', (e) => {
    if (!e.target.closest('input')) e.preventDefault();
  });
  element.addEventListener('click', (e) => {
    if (e.target.closest('button')) player.focus();
  });
}

// lüè → ['lüe', 3]: the syllable without its tone mark, and the cursor
// position just after the letter that takes the mark, found as the first
// letter the mark changes (so ü needs no special case).
function tonelessWithCursor(syl) {
  const [rawsyl, tone] = splittone(syl);
  const toned = addtone(rawsyl, tone);
  let i = 0;
  while (i < rawsyl.length && toned[i] === rawsyl[i]) i++;
  return [rawsyl, i + 1];
}

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// A "hear it, type it back" quiz over a fixed pool of toned syllables.
// The target is only ever heard (via an icon-only listen button, so its
// label can't leak the answer), never shown; the answer field is a real
// syllable-player so the learner can hear their own guess before checking.
// Draws without repeats until the pool is exhausted, then reshuffles.
// Starts blank, the speaker, answer box and Check Answer greyed out:
// its button, labeled Try First Syllable until clicked and Try Next
// Syllable after, starts every question, the first one included.
// With toneonly, each question primes the answer box with the syllable
// minus its tone mark, focused, the cursor just after the letter that
// takes the mark (as a cue), and the learner can only type tone digits.
// The focus is why it starts blank: only a click (Try First/Next Syllable) can
// take it, and a learner's own click into the box would move the cursor.
// With noauralcues, ▶ stays greyed out until the answer is checked (a
// valid one, the same click that reveals the syllable), so the learner
// commits by ear first and can compare afterwards.
// The score line shared by every quiz: "Score: 3/5 (60%)" and a small ↺
// that starts the whole quiz over, so a learner can go for a streak. It
// zeroes state.correct and state.total, then calls the quiz's restart(),
// which puts everything else back as it was on arrival (fresh drawing
// bag included). Greyed out while the score is 0/0.
function createScoreLine(state, restart) {
  const text = document.createElement('span');

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'quiz-score-reset';
  reset.textContent = '↺';
  reset.title = 'start over';
  reset.setAttribute('aria-label', 'start over');

  const element = document.createElement('div');
  element.className = 'quiz-score';
  element.append(text, reset);

  function update() {
    const pct = state.total ? Math.round((state.correct / state.total) * 100) : 0;
    text.textContent = `Score: ${state.correct}/${state.total} (${pct}%)`;
    reset.disabled = state.total === 0;
  }

  reset.addEventListener('click', () => {
    state.correct = 0;
    state.total = 0;
    restart();
    update();
  });

  update();
  return { element, update };
}

function createDictationQuiz(syllables, { toneonly = false, noauralcues = false } = {}) {
  const state = { pool: [...syllables], bag: [], current: null, scored: false, correct: 0, total: 0 };

  const element = document.createElement('div');
  element.className = 'dictation-quiz';

  // Rebuilt each question (a listen button's syllable is fixed at creation),
  // so this slot just holds whichever one is current.
  const listenSlot = document.createElement('span');
  let listenButton = null;

  const answerPlayer = createSyllablePlayer({ toneonly });

  const checkButton = document.createElement('button');
  checkButton.type = 'button';
  checkButton.textContent = 'Check Answer';

  const nextButton = document.createElement('button');
  nextButton.type = 'button';

  const score = createScoreLine(state, restart);

  function nextQuestion() {
    nextButton.textContent = 'Try Next Syllable';
    if (state.bag.length === 0) state.bag = shuffle(state.pool);
    state.current = state.bag.pop();
    state.scored = false;
    listenButton = createListenButton(state.current, { showIcon: true });
    listenSlot.replaceChildren(listenButton.element);
    answerPlayer.setDisabled(false);
    if (noauralcues) answerPlayer.setPlayDisabled(true);
    checkButton.disabled = false;
    if (toneonly) {
      answerPlayer.focus();
      answerPlayer.prime(...tonelessWithCursor(state.current));
    } else {
      answerPlayer.prime('', 0);
    }
  }

  // Before the first question, on arrival and after ↺: a greyed-out
  // speaker in the listen slot (so nothing moves when the real one
  // arrives), an empty greyed-out box and a new drawing bag.
  const placeholder = createListenButton('', { showIcon: true });
  placeholder.element.disabled = true;
  placeholder.element.removeAttribute('title');

  function restart() {
    state.bag = [];
    state.current = null;
    state.scored = false;
    // "First" until the first question is loaded, "Next" from then on.
    nextButton.textContent = 'Try First Syllable';
    listenButton = null;
    listenSlot.replaceChildren(placeholder.element);
    answerPlayer.prime('', 0);
    answerPlayer.setDisabled(true);
    checkButton.disabled = true;
  }

  restart();

  checkButton.addEventListener('click', () => {
    if (!state.current) return;
    const value = answerPlayer.getValue();
    if (value === null) return; // invalid spelling: entry already showed its own hint, not an attempt
    listenButton.setShowIcon(false); // reveal the syllable now that they've committed to an answer
    answerPlayer.setPlayDisabled(false);
    // Only the first valid answer per question is scored, as in <ifspelltest>.
    if (state.scored) return;
    state.scored = true;
    state.total++;
    if (value === state.current) state.correct++;
    score.update();
  });

  nextButton.addEventListener('click', nextQuestion);

  element.append(listenSlot, answerPlayer.element, checkButton, nextButton, score.element);
  keepEntryFocus(element, answerPlayer);

  return { element };
}

// Custom-tag hydration for markdown-rendered HTML: a rendered page passes
// these tags through unchanged (unrecognized elements survive HTML
// parsing intact, attributes and text content included), and each of
// these upgrades one such element into its real component in place.
//
// None of these are self-closing: an unrecognized tag isn't a void
// element under HTML5 parsing rules, so a trailing "/>" is simply
// ignored and the element would otherwise stay open, swallowing
// everything after it until some later, unrelated closing tag happened
// to close it.
//
// <py>mā</py> — purely typographic, not interactive: renders its text in
// the pinyin font (Adventor Pinyin, in fonts/; see .py in style.css), not
// the lesson font. Markdown inside it is kept, so
// <py>b + wo → ~~bwo~~ → bo</py> strikes out just the bwo.
function hydratePy(el) {
  const span = document.createElement('span');
  span.className = 'py';
  span.append(...el.childNodes);
  el.replaceWith(span);
}

// <zy>ㄇㄚ</zy> — <py>'s counterpart for 注音符号: purely typographic, renders
// its text in a Traditional Chinese system font stack. lang="zh-TW" keeps
// the browser from picking Simplified/Japanese glyph variants or fallback
// fonts if none of the named fonts is installed.
function hydrateZy(el) {
  const span = document.createElement('span');
  span.className = 'zy';
  span.lang = 'zh-TW';
  span.textContent = el.textContent;
  el.replaceWith(span);
}

// The <zyconverter> 注音 box a click on a <zytable> symbol types into: set
// when that box gains focus, cleared when its pinyin neighbor does, so a
// click only ever inserts where the learner last put the cursor for 注音.
let zyInsertTarget = null;

function insertZhuyin(text) {
  const input = zyInsertTarget;
  if (!input || !input.isConnected) return;
  input.setRangeText(text, input.selectionStart, input.selectionEnd, 'end');
  input.focus();
}

// <zyconverter></zyconverter> — a 注音 box and a pinyin box with an arrow
// button each way between them, converting a single syllable. Tones are
// ignored: stripped from the input if present, never produced in the
// output. A failed conversion clears the other box and leaves a hint
// under the box that was converted from.
function hydrateZyConverter(el) {
  const element = document.createElement('div');
  element.className = 'zy-converter';

  function createSide(extraClass, placeholder) {
    const side = document.createElement('div');
    side.className = 'zy-converter-side';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = `zy-converter-input ${extraClass}`;
    input.placeholder = placeholder;
    input.autocomplete = 'off';
    input.spellcheck = false;
    const hint = document.createElement('div');
    hint.className = 'entry-hint';
    input.addEventListener('input', () => {
      if (input.value.trim() === '') hint.textContent = '';
    });
    side.append(input, hint);
    return { side, input, hint };
  }

  const zy = createSide('zy', 'bopomofo');
  zy.input.lang = 'zh-TW';
  const py = createSide('py', 'pinyin');

  function convert(from, to, converter) {
    const result = converter(from.input.value);
    to.hint.textContent = '';
    if (result.error) {
      from.hint.textContent = wrapHint(result.error);
      to.input.value = '';
      return;
    }
    from.hint.textContent = '';
    to.input.value = result.output;
  }
  const zyToPy = () => convert(zy, py, zhuyinToPinyin);
  const pyToZy = () => convert(py, zy, pinyinToZhuyin);

  function createArrow(label, title, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'zy-converter-arrow';
    button.textContent = label;
    button.title = title;
    button.addEventListener('click', onClick);
    return button;
  }
  const arrows = document.createElement('div');
  arrows.className = 'zy-converter-arrows';
  arrows.append(
    createArrow('→', 'bopomofo to pinyin', zyToPy),
    createArrow('←', 'pinyin to bopomofo', pyToZy),
  );

  // The box the learner last typed in, which keeps focus through arrow
  // clicks.
  let lastInput = null;
  zy.input.addEventListener('focus', () => { zyInsertTarget = zy.input; lastInput = zy.input; });
  py.input.addEventListener('focus', () => { zyInsertTarget = null; lastInput = py.input; });
  py.input.addEventListener('input', () => autoCorrect(py.input));
  zy.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') zyToPy(); });
  py.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') pyToZy(); });
  keepEntryFocus(element, { focus: () => lastInput?.focus() });

  element.append(zy.side, arrows, py.side);
  el.replaceWith(element);
}

// <zytable groups="ㄅ:b ㄆ:p ㄇ:m ㄈ:f | ㄉ:d ㄊ:t ㄋ:n ㄌ:l"></zytable> — a
// 注音-to-pinyin chart: each "|"-separated group becomes its own small
// two-column table (注音 | pinyin), and the groups sit side by side,
// wrapping onto further lines as the page narrows. Each pair is
// zhuyin:pinyin with no spaces inside it; a lone ":" makes a blank row.
//
// On a page that also has a <zyconverter>, the 注音 cells double as a
// keyboard: clicking one types its symbol into the converter's 注音 box
// at the cursor. The mousedown is swallowed so the click doesn't take
// focus (and with it the cursor) away from that box.
function hydrateZyTable(el, isKeyboard) {
  const groupsAttr = el.getAttribute('groups');
  if (!groupsAttr) {
    renderTagError(el, 'zytable needs a groups attribute');
    return;
  }
  const groups = groupsAttr.split('|').map((g) => g.trim().split(/\s+/).filter(Boolean));
  const bad = groups.flat().find((pair) => pair.split(':').length !== 2);
  if (bad) {
    renderTagError(el, `zytable pair "${bad}" isn't zhuyin:pinyin`);
    return;
  }

  const chart = document.createElement('div');
  chart.className = 'zy-chart';
  for (const group of groups) {
    const table = document.createElement('table');
    table.className = 'zy-group';
    for (const pair of group) {
      const [zy, py] = pair.split(':');
      const row = table.insertRow();
      const zyCell = row.insertCell();
      zyCell.className = 'zy';
      zyCell.lang = 'zh-TW';
      zyCell.textContent = zy;
      if (isKeyboard && zy) {
        zyCell.classList.add('zy-key');
        zyCell.addEventListener('mousedown', (e) => e.preventDefault());
        zyCell.addEventListener('click', () => insertZhuyin(zy));
      }
      const pyCell = row.insertCell();
      pyCell.className = 'py';
      pyCell.textContent = py;
    }
    chart.append(table);
  }
  el.replaceWith(chart);
}

// <pydecomposition> or <zydecomposition> around a five-column markdown
// table (blank lines inside the tag so marked still renders the table):
//
//   <pydecomposition>
//
//   | syllable | initial | final | medial | rime |
//   |----------|---------|-------|--------|------|
//   | gua      | g       | wa    | wu     | a    |
//
//   </pydecomposition>
//
// Rebuilt into a two-level layout: "final" heads a column pair over
// medial and rime, and each syllable takes two rows — the final across
// both columns on top, its medial and rime split beneath, with syllable
// and initial spanning both. Header labels come from the markdown header
// row; empty markdown cells stay empty. Body cells are styled like <py>
// or <zy> to match the tag; the header row keeps the lesson font.
function hydrateDecomposition(el, kind) {
  const source = el.querySelector('table');
  const cols = source && source.rows[0] ? source.rows[0].cells.length : 0;
  if (cols !== 5) {
    renderTagError(el, `${kind}decomposition needs a markdown table with 5 columns: `
      + 'syllable | initial | final | medial | rime');
    return;
  }
  const texts = [...source.rows].map((row) => [...row.cells].map((cell) => cell.textContent.trim()));
  const [heads, ...body] = texts;
  el.replaceWith(createDecompositionTable(heads, body, kind).table);
}

// The <pydecomposition>/<zydecomposition>/<pysplitter> layout, from header
// labels and body rows, each [syllable, initial, final, medial, rime].
// Returns the table plus each body row's five cells, in that same order,
// for a caller that fills them in later.
function createDecompositionTable(heads, body, kind) {
  const [syllableHead, initialHead, finalHead, medialHead, rimeHead] = heads;
  const table = document.createElement('table');
  table.className = 'decomposition';
  const scriptAttrs = kind === 'zy' ? { className: 'zy', lang: 'zh-TW' } : { className: 'py' };
  const addCell = (row, tag, text, attrs = {}) => {
    const cell = document.createElement(tag);
    cell.textContent = text;
    Object.assign(cell, attrs);
    row.append(cell);
    return cell;
  };

  const thead = table.createTHead();
  const head1 = thead.insertRow();
  addCell(head1, 'th', syllableHead);
  addCell(head1, 'th', initialHead);
  addCell(head1, 'th', finalHead, { colSpan: 2 });
  const head2 = thead.insertRow();
  addCell(head2, 'th', '');
  addCell(head2, 'th', '');
  addCell(head2, 'th', medialHead);
  addCell(head2, 'th', rimeHead);

  const tbody = table.createTBody();
  const cells = body.map(([syllable, initial, final, medial, rime]) => {
    const top = tbody.insertRow();
    const bottom = tbody.insertRow();
    return [
      addCell(top, 'td', syllable, { ...scriptAttrs, rowSpan: 2 }),
      addCell(top, 'td', initial, { ...scriptAttrs, rowSpan: 2 }),
      addCell(top, 'td', final, { ...scriptAttrs, colSpan: 2 }),
      addCell(bottom, 'td', medial, scriptAttrs),
      addCell(bottom, 'td', rime, scriptAttrs),
    ];
  });
  return { table, cells };
}

// <pysplitter></pysplitter> — the <pydecomposition> layout for a single
// syllable the learner types: a pinyin box, its hint, and a "split"
// button stacked in the syllable cell (as in <dictation>). Split (or
// Enter) checks the syllable with parse() and fills in initial, final,
// medial, and rime from splitrawsyl(). Tone marks aren't accepted. A
// failed split clears the other cells and leaves a hint. Split is
// disabled while the box is empty, and any edit to the box clears the
// other cells at once, so they never show the split of something other
// than what's in the box. Edits leave the hint alone, so the learner can
// still read it while fixing the syllable, until the box is emptied.
function hydratePySplitter(el) {
  const heads = ['syllable', 'initial', 'final', 'medial', 'rime'];
  const { table, cells } = createDecompositionTable(heads, [['', '', '', '', '']], 'py');
  table.classList.add('py-splitter');
  const [syllableCell, ...partCells] = cells[0];

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'entry-input py';
  input.placeholder = 'pinyin';
  input.autocomplete = 'off';
  input.spellcheck = false;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'split';
  button.disabled = true;
  const hint = document.createElement('div');
  hint.className = 'entry-hint';
  const entry = document.createElement('div');
  entry.className = 'py-splitter-entry';
  entry.append(input, hint, button);
  syllableCell.append(entry);

  const clearParts = () => partCells.forEach((cell) => { cell.textContent = ''; });

  function split() {
    if (button.disabled) return;
    const rawsyl = input.value.toLowerCase().trim();
    clearParts();
    hint.textContent = '';
    if (/\s/.test(rawsyl)) {
      hint.textContent = 'enter just one syllable';
    } else if (splittone(rawsyl)[1] !== 0) {
      hint.textContent = 'leave off the tone mark';
    } else if (parse(rawsyl)) {
      hint.textContent = wrapHint(parse(rawsyl));
    } else {
      splitrawsyl(rawsyl).forEach((part, i) => { partCells[i].textContent = part; });
    }
  }

  button.addEventListener('click', split);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') split(); });
  input.addEventListener('input', () => {
    autoCorrect(input);
    clearParts();
    button.disabled = input.value.trim() === '';
    if (button.disabled) hint.textContent = '';
  });
  keepEntryFocus(table, input);
  el.replaceWith(table);
}

// <syllableentry></syllableentry> — an embedded interactive syllable-entry
// box, no priming, no play button: just the input + validation hint, same
// component createBox()/createSyllablePlayer() are themselves built from.
function hydrateSyllableEntry(el) {
  const entry = createSyllableEntry();
  const wrapper = document.createElement('div');
  wrapper.className = 'syllable-entry-embed';
  wrapper.append(entry.input, entry.hint);
  el.replaceWith(wrapper);
}

// <syllableplayer></syllableplayer> — an embedded interactive syllable
// entry plus play button, identical to what "Hear a Syllable" creates as
// a draggable box, minus the drag handle/close chrome.
function hydrateSyllablePlayer(el) {
  const player = createSyllablePlayer();
  player.element.classList.add('syllable-player-embed');
  el.replaceWith(player.element);
}

// <listen syl="mā má mǎ mà" icon></listen> — a wrapping grid of listen
// buttons. `icon` is a boolean-presence attribute: present shows the
// generic speaker icon on every button, absent (the default) shows the
// syllable text. label="mystery" shows that text instead, on every
// button; `icon` wins if both are given. `square` (boolean-presence)
// makes every button 44×44 instead of 112×44, for short labels. `ruby`
// (boolean-presence) puts a ruby line over each button, zh + é, and
// `ruby eg` makes its final clickable (see createListenButton).
function hydrateListen(el) {
  const syllables = el.getAttribute('syl').trim().split(/\s+/);
  const showIcon = el.hasAttribute('icon');
  const label = el.getAttribute('label');
  const square = el.hasAttribute('square');
  const rubyAttrs = readRubyAttrs(el, 'listen', syllables);
  if (!rubyAttrs) return;
  console.log('<listen> syl:', syllables, 'icon:', showIcon, 'label:', label, 'square:', square);
  const grid = createListenGrid(syllables, { showIcon, label, square, ...rubyAttrs });
  el.replaceWith(grid.element);
}

// <tonerows rawsyl="ma pa"></tonerows> — one row per syllable, 4 tones each.
// Takes `ruby` and `ruby eg` like <listen>, for every button.
function hydrateToneRows(el) {
  const rawsylList = el.getAttribute('rawsyl').trim().split(/\s+/);
  const toned = rawsylList.flatMap((rawsyl) => [1, 2, 3, 4].map((tone) => addtone(rawsyl, tone)));
  const rubyAttrs = readRubyAttrs(el, 'tonerows', toned);
  if (!rubyAttrs) return;
  console.log('<tonerows> rawsyl:', rawsylList);
  const rows = createToneRows(rawsylList, rubyAttrs);
  el.replaceWith(rows.element);
}

// The ruby and eg boolean attributes of <listen> and <tonerows>. eg
// without ruby, or a syllable a ruby line can't show, turns el into a
// red error and returns null.
function readRubyAttrs(el, tag, syllables) {
  const ruby = el.hasAttribute('ruby');
  const eg = el.hasAttribute('eg');
  if (eg && !ruby) {
    renderTagError(el, `${tag}: eg only works with ruby`);
    return null;
  }
  const error = ruby ? rubyError(syllables) : null;
  if (error) {
    renderTagError(el, `${tag}: ${error}`);
    return null;
  }
  return { ruby, eg };
}

// Every final that fits at least one initial, written as with no initial,
// in table order: the default when a tag's f is left out. ê, er and yo
// combine with no initial, and neither do o (bo is b + wo) or weng (dong
// is d + ong).
const ALL_FINALS = [
  'a', 'e', 'ai', 'ei', 'ao', 'ou', 'an', 'en', 'ang', 'eng', 'ong', '-i',
  'yi', 'ya', 'ye', 'yao', 'you', 'yan', 'yin', 'yang', 'ying', 'yong',
  'wu', 'wa', 'wo', 'wai', 'wei', 'wan', 'wen', 'wang',
  'yu', 'yue', 'yuan', 'yun',
];

// The i, f and exclude attributes shared by <initialfinal>, <ifspelltest>
// and <initialtest>: initials; finals written as they are with no initial
// (yan, wan, ying), or -i for the final of zhi chi shi ri zi ci si (which
// splitrawsyl() writes (-i)); and, optionally, toneless syllables to leave out,
// such as bo po mo fo before that spelling has been taught. With no f, every
// final in ALL_FINALS is offered. Returns the initials and, for each one,
// the finals that fit it; or null, having turned el into a red error.
//
// A pair fits if it combines into a syllable that parse() accepts and
// that splits back into the same initial and final, and that syllable
// isn't excluded. parse() alone isn't enough: a slip like d + yu combines
// into a real syllable (du, really d + wu). An initial with no final that
// fits, a final given in f with no initial that fits, or an excluded
// syllable that no pair makes (likely a typo) is an error. Finals from
// ALL_FINALS aren't checked that way: most fit none of a tag's initials.
//
// <initialtest> alone may split i into groups with | (i="x sh s | j zh z"),
// each checked against f on its own: every final given in f must fit some
// initial in every group. exclude is checked across all groups together.
// It alone may also take shuffle (read by hydrateInitialTest); either one
// in another tag is an error. Also returns the groups, which for the other
// tags is always just [initials].
function readInitialFinalAttrs(el, tag) {
  const split = (value) => value.trim().split(/\s+/).filter(Boolean);
  const groups = (el.getAttribute('i') || '').split('|').map((group) => [...new Set(split(group))]);
  const initials = [...new Set(groups.flat())];
  const givenFinals = split(el.getAttribute('f') || '');
  const finals = givenFinals.length > 0 ? givenFinals : ALL_FINALS;
  const excluded = split(el.getAttribute('exclude') || '');
  if (tag !== 'initialtest' && groups.length > 1) {
    renderTagError(el, `${tag}: only initialtest can split i into groups with |`);
    return null;
  }
  if (tag !== 'initialtest' && el.hasAttribute('shuffle')) {
    renderTagError(el, `${tag}: only initialtest takes shuffle`);
    return null;
  }
  if (initials.length === 0) {
    renderTagError(el, `${tag} needs an i attribute`);
    return null;
  }
  if (groups.some((group) => group.length === 0)) {
    renderTagError(el, `${tag}: i has an empty group of initials`);
    return null;
  }
  const made = new Set();
  const fits = (i, f) => {
    const rawsyl = initialfinal(i, f);
    if (!rawsyl || parse(rawsyl) !== '') return false;
    const [splitInitial, splitFinal] = splitrawsyl(rawsyl);
    if (splitInitial !== i || (splitFinal === '(-i)' ? '-i' : splitFinal) !== f) return false;
    made.add(rawsyl);
    return !excluded.includes(rawsyl);
  };
  const finalsFor = new Map(initials.map((i) => [i, finals.filter((f) => fits(i, f))]));
  const lonelyInitials = initials.filter((i) => finalsFor.get(i).length === 0);
  const strayExcluded = excluded.filter((rawsyl) => !made.has(rawsyl));
  const problems = [];
  if (strayExcluded.length > 0) problems.push(`no pair makes excluded ${strayExcluded.join(', ')}`);
  if (lonelyInitials.length > 0) problems.push(`no final fits ${lonelyInitials.join(', ')}`);
  groups.forEach((group) => {
    const lonelyFinals = givenFinals.filter((f) => !group.some((i) => finalsFor.get(i).includes(f)));
    if (lonelyFinals.length === 0) return;
    const where = groups.length > 1 ? ` in ${group.join(' ')}` : '';
    problems.push(`no initial${where} fits ${lonelyFinals.join(', ')}`);
  });
  if (problems.length > 0) {
    renderTagError(el, `${tag}: ${problems.join('; ')}`);
    return null;
  }
  return { initials, finalsFor, groups };
}

// <initialfinal i="z c s" f="a e ai"></initialfinal> — a dropdown of
// initials and a dropdown of finals (finals written as they are with no
// initial: yan, wan, ying), and a "create" button, enabled once both are
// chosen, that adds that syllable's 4 tones as a row at the bottom, or
// flashes the row if it's already there. A separate button (rather than
// adding a row whenever a dropdown changes) lets a deleted row be made
// again without changing the dropdowns first. Rows can be dragged into
// any order and deleted, so a learner can line up, say, za and ca to
// compare them.
//
// The final dropdown stays disabled until an initial is chosen, and then
// offers only the finals that fit it, so one tag can pair j with yu and
// zh with wu (ju, zhu) without offering j + wu. Switching initials keeps
// the chosen final if it still fits, otherwise blanks it.
//
// The rows last until the learner deletes them: leaving the section and
// coming back (say, after failing a quiz on what they'd practiced) brings
// back the very same widget, rows, order, dropdowns and all (see
// keepWidget; fresh opts out).
function hydrateInitialFinal(el) {
  const attrs = readInitialFinalAttrs(el, 'initialfinal');
  if (!attrs) return;
  const { initials, finalsFor } = attrs;

  // The hidden, disabled first option is the placeholder: it shows in the
  // closed dropdown until a choice is made, but never in the open list.
  function createSelect(label, values) {
    const select = document.createElement('select');
    select.setAttribute('aria-label', label);
    const placeholder = new Option(label, '');
    placeholder.disabled = true;
    placeholder.hidden = true;
    placeholder.selected = true;
    select.add(placeholder);
    values.forEach((value) => select.add(new Option(value)));
    return select;
  }
  const initialSelect = createSelect('initial', initials);
  const finalSelect = createSelect('final', []);
  finalSelect.disabled = true;

  function updateFinals() {
    const kept = finalSelect.value;
    const fitting = finalsFor.get(initialSelect.value);
    while (finalSelect.options.length > 1) finalSelect.remove(1);
    fitting.forEach((f) => finalSelect.add(new Option(f)));
    if (fitting.includes(kept)) finalSelect.value = kept;
    else finalSelect.options[0].selected = true;
    finalSelect.disabled = false;
  }

  const plus = document.createElement('span');
  plus.textContent = '+';
  const create = document.createElement('button');
  create.type = 'button';
  create.className = 'initial-final-create';
  create.textContent = 'create';
  create.disabled = true;
  const choice = document.createElement('div');
  choice.className = 'initial-final-choice';
  choice.append(initialSelect, plus, finalSelect, create);

  const rows = document.createElement('div');
  rows.className = 'initial-final-rows';
  makeReorderable(rows);

  function flash(row) {
    row.classList.remove('flash');
    row.getBoundingClientRect(); // so re-adding the class restarts the animation
    row.classList.add('flash');
  }

  function createRow(rawsyl) {
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'reorder-handle';
    handle.textContent = '⠿';
    handle.setAttribute('aria-label', `move ${rawsyl}`);
    handle.title = 'drag to move';

    const grid = createListenGrid([1, 2, 3, 4].map((tone) => addtone(rawsyl, tone)));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'row-delete';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `delete ${rawsyl}`);
    remove.title = 'delete';

    const row = document.createElement('div');
    row.className = 'initial-final-row';
    row.dataset.rawsyl = rawsyl;
    row.append(handle, grid.element, remove);
    remove.addEventListener('click', () => row.remove());
    return row;
  }

  function choose() {
    if (!initialSelect.value || !finalSelect.value) return;
    const rawsyl = initialfinal(initialSelect.value, finalSelect.value);
    let row = [...rows.children].find((r) => r.dataset.rawsyl === rawsyl);
    if (row) {
      flash(row);
    } else {
      row = createRow(rawsyl);
      rows.append(row);
    }
    row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  const updateCreate = () => {
    create.disabled = !initialSelect.value || !finalSelect.value;
  };
  initialSelect.addEventListener('change', () => {
    updateFinals();
    updateCreate();
  });
  finalSelect.addEventListener('change', updateCreate);
  create.addEventListener('click', choose);

  const element = document.createElement('div');
  element.className = 'initial-final';
  element.append(choice, rows);
  el.replaceWith(element);
  return element;
}

// <ifspelltest i="d t" f="you wei"></ifspelltest> — a spelling quiz on
// putting an initial and a final together, with the same attributes as
// <initialfinal>. It starts blank; each question, from Try First/Next Syllable,
// shows an initial and a final with a tone mark (d + yóu →), and the
// learner types the syllable they spell (diú) into a syllable player.
// Clicking play checks it: only the right answer plays;
// anything else, misspelled, wrongly toned or just a different syllable,
// shows a hint and stays silent. The right spelling with no tone mark at
// all gets a hint but no score, since a missing mark is a lesser slip than
// a wrong one. Otherwise only the first click per question is scored, so
// fixing an answer after a hint doesn't change the tally, and the answer
// is never revealed. Questions are drawn like <dictation>'s: no repeats
// until every pair has come up in every tone, then reshuffled.
function hydrateIfSpellTest(el) {
  const attrs = readInitialFinalAttrs(el, 'ifspelltest');
  if (!attrs) return;
  const { initials, finalsFor } = attrs;
  const pool = initials.flatMap((initial) => finalsFor.get(initial)
    .flatMap((final) => [1, 2, 3, 4].map((tone) => ({ initial, final, tone }))));
  const state = { bag: [], current: null, scored: false, correct: 0, total: 0 };

  const initialCell = document.createElement('span');
  initialCell.className = 'py if-spell-test-initial';
  const plus = document.createElement('span');
  plus.className = 'if-spell-test-sign';
  plus.textContent = '+';
  const finalCell = document.createElement('span');
  finalCell.className = 'py if-spell-test-final';
  const arrow = document.createElement('span');
  arrow.className = 'if-spell-test-sign';
  arrow.textContent = '→';
  const player = createSyllablePlayer({ onPlay: check });
  const question = document.createElement('div');
  question.className = 'if-spell-test-question';
  question.append(initialCell, plus, finalCell, arrow, player.element);

  const nextButton = document.createElement('button');
  nextButton.type = 'button';

  const score = createScoreLine(state, restart);

  // Before the first question, on arrival and after ↺: initial and final
  // blank, the answer box empty and greyed out, a new drawing bag.
  function restart() {
    state.bag = [];
    state.current = null;
    state.scored = false;
    // "First" until the first question is loaded, "Next" from then on.
    nextButton.textContent = 'Try First Syllable';
    initialCell.textContent = '';
    finalCell.textContent = '';
    player.prime('', 0);
    player.setDisabled(true);
  }

  function nextQuestion() {
    nextButton.textContent = 'Try Next Syllable';
    if (state.bag.length === 0) state.bag = shuffle(pool);
    const { initial, final, tone } = state.bag.pop();
    state.current = addtone(initialfinal(initial, final), tone);
    state.scored = false;
    initialCell.textContent = initial;
    finalCell.textContent = addtone(final, tone);
    player.setDisabled(false);
    player.prime('', 0);
  }

  function check() {
    if (!state.current) return; // no question until Try First Syllable is clicked
    // The right spelling with no tone mark yet isn't scored either way;
    // getValue() still shows the entry's own "tone mark is missing" hint.
    const [rawsyl, tone] = splittone(player.getText());
    if (tone === 0 && rawsyl === splittone(state.current)[0]) {
      player.getValue();
      return;
    }
    const value = player.getValue(); // null if misspelled: the entry already showed its own hint
    const right = value === state.current;
    if (right) playSyllable(value);
    else if (value !== null) player.showHint("that's not the syllable these make");
    if (!state.scored) {
      state.scored = true;
      state.total++;
      if (right) state.correct++;
      score.update();
    }
  }

  restart();

  nextButton.addEventListener('click', nextQuestion);

  const element = document.createElement('div');
  element.className = 'if-spell-test';
  element.append(question, nextButton, score.element);
  keepEntryFocus(element, player);
  el.replaceWith(element);
  return element;
}

// <initialtest i="z c s" f="a e ai"></initialtest> — a quiz on
// hearing initials, with the same attributes as <initialfinal>. Each
// question is a syllable behind an icon-only listen button, heard as often
// as the learner likes; below it, one square button per initial in i.
// Clicking one answers: the listen button reveals the syllable, a green ✓
// appears under the right initial and, if the choice was wrong, a red ✗
// under the chosen one. Only that first click counts; the square buttons
// do nothing more until Try Next Syllable. Questions are drawn like
// <ifspelltest>'s: no repeats until every pair has come up in every tone.
//
// A bare suffix attribute (<initialtest suffix ...>) adds a line above
// the listen button showing the syllable as written minus its initial,
// tone mark and all (juǎn → -uǎn). It's for finals that look alike but
// don't sound alike, such as ju (j + yu) and zhu (zh + wu): with
// f="yuan wan" and i="j zh z", every question reads -uan and only the
// ear can tell them apart. Choosing i and f so the suffix doesn't give
// the answer away is up to the lesson writer.
//
// i can be split into groups with | (i="x sh s | j zh z | q ch c"). Each
// question picks a group at random, every group equally likely, then
// draws from that group's own bag; the answer buttons are that group's
// initials. A bare shuffle attribute puts the answer buttons in a new
// random order each question instead of the order written in i.
function hydrateInitialTest(el) {
  const attrs = readInitialFinalAttrs(el, 'initialtest');
  if (!attrs) return;
  const { finalsFor, groups } = attrs;
  const shuffleChoices = el.hasAttribute('shuffle');
  const suffixLine = el.hasAttribute('suffix') ? document.createElement('div') : null;
  if (suffixLine) suffixLine.className = 'py initial-test-suffix';
  const quizGroups = groups.map((initials) => ({
    initials,
    pool: initials.flatMap((initial) => finalsFor.get(initial)
      .flatMap((final) => [1, 2, 3, 4].map((tone) => ({ initial, final, tone })))),
    bag: [],
  }));
  const state = { current: null, answered: false, correct: 0, total: 0 };

  // Rebuilt each question, like <dictation>'s: a listen button's syllable
  // is fixed at creation.
  const listenSlot = document.createElement('span');
  let listenButton = null;

  // The answer buttons borrow the square listen button's look, though
  // they choose rather than play. Each sits above a fixed-height slot for
  // its mark, so a mark appearing never shifts anything. Rebuilt each
  // question, since the group and the order can change.
  const choices = document.createElement('div');
  choices.className = 'initial-test-choices';
  const marks = new Map();

  function renderChoices(initials) {
    marks.clear();
    choices.replaceChildren(...initials.map((initial) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'listen-btn listen-btn-square';
      button.textContent = initial;
      button.addEventListener('click', () => answer(initial));
      const mark = document.createElement('span');
      mark.className = 'initial-test-mark';
      marks.set(initial, mark);
      const choice = document.createElement('div');
      choice.className = 'initial-test-choice';
      choice.append(button, mark);
      return choice;
    }));
  }

  const nextButton = document.createElement('button');
  nextButton.type = 'button';
  nextButton.textContent = 'Try Next Syllable';

  const score = createScoreLine(state, restart);

  // ↺ gives every group a new drawing bag. There's no blank state to go
  // back to (a question is always on screen), so the current one stays.
  function restart() {
    quizGroups.forEach((group) => { group.bag = []; });
  }

  function setMark(initial, text, kind) {
    const mark = marks.get(initial);
    mark.textContent = text;
    mark.className = kind ? `initial-test-mark ${kind}` : 'initial-test-mark';
  }

  function nextQuestion() {
    const group = quizGroups[Math.floor(Math.random() * quizGroups.length)];
    if (group.bag.length === 0) group.bag = shuffle(group.pool);
    const { initial, final, tone } = group.bag.pop();
    state.current = { initial, syl: addtone(initialfinal(initial, final), tone) };
    state.answered = false;
    listenButton = createListenButton(state.current.syl, { showIcon: true });
    listenSlot.replaceChildren(listenButton.element);
    if (suffixLine) suffixLine.textContent = `-${state.current.syl.slice(initial.length)}`;
    renderChoices(shuffleChoices ? shuffle(group.initials) : group.initials);
  }

  function answer(initial) {
    if (state.answered) return;
    state.answered = true;
    state.total++;
    listenButton.setShowIcon(false);
    setMark(state.current.initial, '✓', 'right');
    if (initial === state.current.initial) state.correct++;
    else setMark(initial, '✗', 'wrong');
    score.update();
  }

  nextButton.addEventListener('click', nextQuestion);

  const element = document.createElement('div');
  element.className = 'initial-test';
  if (suffixLine) element.append(suffixLine);
  element.append(listenSlot, choices, nextButton, score.element);
  el.replaceWith(element);

  nextQuestion();
  return element;
}

// <dictation syl="pā tā" rawsyl="yi wu yu"></dictation> — a dictation quiz
// over the combined pool: syl's syllables used as given, each of rawsyl's
// expanded to all 4 tones. Either attribute alone is fine; at least one
// is required.
// Resolves an attribute's value into a flat array of syllables. Each
// token is resolved independently — a literal syllable, or (if it starts
// with @) expanded to a named set's contents (looked up in namedSets,
// built from <cartesian>/<syllableset> in the topic's preamble). The two
// can be freely mixed within one attribute: the @ prefix is distinctive
// enough on its own that there's no ambiguity per token.
function resolveSetAttr(attrValue, namedSets) {
  if (!attrValue) return [];
  const tokens = attrValue.trim().split(/\s+/).filter(Boolean);
  return tokens.flatMap((t) => {
    if (!t.startsWith('@')) return [t];
    const refName = t.slice(1);
    const set = namedSets.get(refName);
    if (!set) throw new Error(`references unknown set "${refName}"`);
    return [...set];
  });
}

// <dictation syl="pā tā" rawsyl="yi wu yu"></dictation> — a dictation quiz
// over the combined pool: syl's syllables used as given, each of rawsyl's
// expanded to all 4 tones. Either attribute alone is fine; at least one is
// required. Either attribute's value may instead be one or more @name
// references (never mixed with literals) into namedSets. Boolean toneonly
// makes it a quiz on tones only, and boolean noauralcues holds back ▶
// until the answer is checked (see createDictationQuiz). The question's
// own sound button isn't a cue: it's the question.
function hydrateDictation(el, namedSets) {
  const sylAttr = el.getAttribute('syl');
  const rawsylAttr = el.getAttribute('rawsyl');
  if (!sylAttr && !rawsylAttr) {
    renderTagError(el, 'dictation needs a syl and/or rawsyl attribute');
    return;
  }

  let syllables;
  try {
    const sylList = resolveSetAttr(sylAttr, namedSets);
    const rawsylList = resolveSetAttr(rawsylAttr, namedSets);
    const expanded = rawsylList.flatMap((rawsyl) => [1, 2, 3, 4].map((tone) => addtone(rawsyl, tone)));
    syllables = [...sylList, ...expanded];
    console.log('<dictation> pool:', syllables);
  } catch (err) {
    renderTagError(el, err.message);
    return;
  }

  const quiz = createDictationQuiz(syllables, {
    toneonly: el.hasAttribute('toneonly'),
    noauralcues: el.hasAttribute('noauralcues'),
  });
  el.replaceWith(quiz.element);
  return quiz.element;
}

// Separate from the pinyin audioCache in script.js, since these are
// arbitrary English-audio filenames, not derived from a syllable+tone.
const egAudioCache = new Map();
const EG_DIR = 'sound/eg';
const EG_AUDIO_SOURCES = [
  { dir: EG_DIR, ext: 'wav' },
  { dir: EG_DIR, ext: 'mp3' },
];

function playEgSound(src) {
  let audio = egAudioCache.get(src);
  if (!audio) {
    audio = loadAudio(src, EG_AUDIO_SOURCES);
    egAudioCache.set(src, audio);
  }
  audio.currentTime = 0;
  audio.play().catch((err) => console.error(err));
}

// A tag-authoring mistake (missing required attribute, etc.) is made
// visible on the page itself, not just a devtools warning, so it's caught
// by looking at the lesson rather than checking the console.
function renderTagError(el, message) {
  console.warn(message);
  const span = document.createElement('span');
  span.className = 'tag-error';
  span.textContent = `${el.textContent} [${message}]`;
  el.replaceWith(span);
}

// <eg src="...">text</eg> — inline, italic+underline, clickable English
// audio (an English-vs-Chinese pronunciation comparison snippet).

function hydrateEg(el) {
  const src = el.getAttribute('src');
  if (!src) {
    renderTagError(el, '<eg> is missing its required src attribute');
    return;
  }
  const span = document.createElement('span');
  span.className = 'eg';
  // Moved, not copied as text, so inline markup inside survives (e.g. a
  // <span style="visibility: hidden"> that pads a cell for alignment).
  span.append(...el.childNodes);
  span.tabIndex = 0;
  span.setAttribute('role', 'button');
  span.addEventListener('click', () => playEgSound(src));
  el.replaceWith(span);
}

// <egpy>ma</egpy> — inline, <py>'s font plus an underline, clickable.
// Displays exactly what was written; if it has no tone mark, defaults to
// first tone for playback only (the display stays toneless as written).
function hydrateEgPy(el) {
  const text = el.textContent;
  const [rawsyl, tone] = splittone(text);
  const toPlay = tone === 0 ? addtone(rawsyl, 1) : text;

  const span = document.createElement('span');
  span.className = 'py egpy';
  span.textContent = text;
  span.tabIndex = 0;
  span.setAttribute('role', 'button');
  span.addEventListener('click', () => playSyllable(toPlay));
  el.replaceWith(span);
}

// <egsentence src="...">Quoted text.</egsentence> — block-level version of
// <eg>: same italic+underline text, plus a speaker icon since a full
// sentence isn't as visually self-evident as a single clickable word.
function hydrateEgSentence(el) {
  const src = el.getAttribute('src');
  if (!src) {
    renderTagError(el, '<egsentence> is missing its required src attribute');
    return;
  }
  const container = document.createElement('div');
  container.className = 'eg-sentence';
  container.tabIndex = 0;
  container.setAttribute('role', 'button');
  container.addEventListener('click', () => playEgSound(src));

  const icon = document.createElement('span');
  icon.textContent = '🔊';
  icon.setAttribute('aria-hidden', 'true');

  const text = document.createElement('span');
  text.className = 'eg';
  text.textContent = el.textContent;

  container.append(icon, text);
  el.replaceWith(container);
}

// <hideable show="show hints" hide="hide hints"> around any lesson
// content (blank lines inside the tag so marked still renders the
// markdown inside it):
//
//   <hideable show="show hints" hide="hide hints">
//
//   <py>you ⟶ iu</py>
//
//   </hideable>
//
// The content starts hidden behind a "▸ show" link; clicking it shows
// the content and the link text switches to the hide text, and clicking
// again hides it. The link stays above the content so it doesn't move
// when toggled. show/hide default to "show"/"hide" if left out. A bare
// visible attribute (<hideable visible ...>) starts it shown instead.
//
// Like <initialfinal>, it remembers: leaving the section and coming back
// finds it shown or hidden as the learner last left it. kept holds the
// section's hideables' hidden states in page order; n is this tag's place
// among them. A bare fresh attribute opts out: that one starts over from
// visible (or not) every time the section is shown.
function hydrateHideable(el, kept, n) {
  const fresh = el.hasAttribute('fresh');
  const showText = el.getAttribute('show') || 'show';
  const hideText = el.getAttribute('hide') || 'hide';

  const container = document.createElement('div');
  container.className = 'hideable';

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'hideable-toggle';

  const body = document.createElement('div');
  body.className = 'hideable-body';
  body.append(...el.childNodes);

  const setHidden = (hidden) => {
    body.hidden = hidden;
    toggle.textContent = hidden ? showText : hideText;
    toggle.setAttribute('aria-expanded', String(!hidden));
    if (!fresh) kept[n] = hidden;
  };
  // A mouse click leaves focus where it was (e.g. in an <ifspelltest>
  // entry box) so the learner can peek at hints and keep typing.
  toggle.addEventListener('mousedown', (e) => e.preventDefault());
  toggle.addEventListener('click', () => setHidden(!body.hidden));
  const remembered = fresh ? undefined : kept[n];
  setHidden(remembered ?? !el.hasAttribute('visible'));

  container.append(toggle, body);
  el.replaceWith(container);
}

// <labeledlist> around a markdown list (blank lines inside the tag, as
// with <hideable>) whose items each start with a label ending in a colon:
//
//   <labeledlist>
//
//   - 1st tone: <eg src="dialogue-you">You</eg> go!
//   - 2nd tone: Who, <eg src="dialogue-me">me</eg>?
//
//   </labeledlist>
//
// The labels stand where the bullets (or numbers) would be, and the text
// after them lines up in one column. Each label runs up to the first
// colon, which stays with it. An item without one is an error.
function hydrateLabeledList(el) {
  const list = [...el.children].find((child) => child.matches('ul, ol'));
  if (!list) {
    renderTagError(el, 'labeledlist needs a list inside it, with blank lines around the list');
    return;
  }
  const items = [...list.children];
  if (!items.every(labelEnd)) {
    renderTagError(el, 'every item in a labeledlist needs a label ending in a colon');
    return;
  }
  items.forEach((li) => {
    const { node, offset } = labelEnd(li);
    const rest = node.splitText(offset);
    rest.textContent = rest.textContent.replace(/^\s+/, '');
    const label = document.createElement('span');
    label.className = 'labeled-list-label';
    const text = document.createElement('span');
    text.className = 'labeled-list-text';
    const nodes = [...li.childNodes];
    const split = nodes.indexOf(rest);
    label.append(...nodes.slice(0, split));
    text.append(...nodes.slice(split));
    li.append(label, text);
  });
  list.classList.add('labeled-list');
  el.replaceWith(list);
}

// Where an item's label ends: just past the first colon in its text
// (looking only at the item's own text, not inside tags), or null.
function labelEnd(li) {
  for (const node of li.childNodes) {
    if (node.nodeType !== Node.TEXT_NODE) continue;
    const i = node.textContent.indexOf(':');
    if (i !== -1) return { node, offset: i + 1 };
  }
  return null;
}

// A widget the learner sets up (rows made, a quiz part way through) stays
// as they left it when they leave the section and come back: the very
// same element the tag built last time goes back in its place, instead
// of a new one. kept holds a section's built widgets of one kind in page
// order; n is this tag's place among the section's tags of that kind.
// build is the tag's hydrate function, which returns the element it built
// (nothing on a tag error, so an error is rebuilt each time). A bare
// fresh attribute opts out: that widget starts over every time the
// section is shown, e.g. a how-to demo.
function keepWidget(el, kept, n, build) {
  const fresh = el.hasAttribute('fresh');
  if (kept[n] && !fresh) {
    el.replaceWith(kept[n]);
    return;
  }
  const element = build(el);
  if (element && !fresh) kept[n] = element;
}

// kept is the section's store of what outlives leaving it, the same object
// every time the section is shown: built widgets per kind (see
// keepWidget) and kept.hideable, its shown/hidden states (see
// hydrateHideable).
function hydratePage(root, namedSets, kept) {
  root.querySelectorAll('py').forEach(hydratePy);
  root.querySelectorAll('zy').forEach(hydrateZy);
  const hasZyConverter = root.querySelector('zyconverter') !== null;
  root.querySelectorAll('zyconverter').forEach(hydrateZyConverter);
  root.querySelectorAll('zytable').forEach((el) => hydrateZyTable(el, hasZyConverter));
  root.querySelectorAll('pydecomposition').forEach((el) => hydrateDecomposition(el, 'py'));
  root.querySelectorAll('zydecomposition').forEach((el) => hydrateDecomposition(el, 'zy'));
  root.querySelectorAll('pysplitter').forEach(hydratePySplitter);
  root.querySelectorAll('eg').forEach(hydrateEg);
  root.querySelectorAll('egpy').forEach(hydrateEgPy);
  root.querySelectorAll('egsentence').forEach(hydrateEgSentence);
  root.querySelectorAll('syllableentry').forEach(hydrateSyllableEntry);
  root.querySelectorAll('syllableplayer').forEach(hydrateSyllablePlayer);
  root.querySelectorAll('listen').forEach(hydrateListen);
  root.querySelectorAll('tonerows').forEach(hydrateToneRows);
  root.querySelectorAll('initialfinal')
    .forEach((el, n) => keepWidget(el, kept.initialfinal, n, hydrateInitialFinal));
  root.querySelectorAll('ifspelltest')
    .forEach((el, n) => keepWidget(el, kept.ifspelltest, n, hydrateIfSpellTest));
  root.querySelectorAll('initialtest')
    .forEach((el, n) => keepWidget(el, kept.initialtest, n, hydrateInitialTest));
  root.querySelectorAll('dictation')
    .forEach((el, n) => keepWidget(el, kept.dictation, n, (tag) => hydrateDictation(tag, namedSets)));
  root.querySelectorAll('hideable').forEach((el, n) => hydrateHideable(el, kept.hideable, n));
  root.querySelectorAll('labeledlist').forEach(hydrateLabeledList);
}

// ---- Lessons panel: manifest + topic loading + panel UI ----

const LESSONS_DIR = 'lessons';

// Loaded lazily on first panel open, not at page load.
let manifestPromise = null;

function loadManifest() {
  if (!manifestPromise) {
    manifestPromise = fetch(`${LESSONS_DIR}/toc.txt`)
      .then((res) => res.text())
      .then((text) => text.split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith('#'))
        .map((line) => {
          const match = line.match(/^(\S+)\s+(.*)$/);
          if (!match) return null;
          const file = match[1].endsWith('.md') ? match[1] : `${match[1]}.md`;
          return { file, title: match[2].trim() };
        })
        .filter(Boolean));
  }
  return manifestPromise;
}

// Splits raw markdown on "## " lines *before* any HTML rendering, so the
// heading itself is consumed as the page's title and never duplicated in
// the rendered body. Anything before the first "## " (the preamble) is
// where <cartesian>/<syllableset> definitions live — returned separately,
// never rendered as page content.
function splitPages(raw) {
  const parts = raw.split(/^## (.*)$/m);
  const preamble = parts[0];
  const pages = [];
  for (let i = 1; i < parts.length; i += 2) {
    pages.push({ title: parts[i].trim(), rawBody: parts[i + 1] });
  }
  return { preamble, pages };
}

// <cartesian name="syl1" i="p t k" f="a e ai"></cartesian> — the cross
// product of every initial in `i` with every final in `f`, named `name`.
function applyCartesian(el, namedSets) {
  const name = el.getAttribute('name');
  if (!name) throw new Error('<cartesian> is missing a name attribute');
  const initials = (el.getAttribute('i') || '').trim().split(/\s+/).filter(Boolean);
  const finals = (el.getAttribute('f') || '').trim().split(/\s+/).filter(Boolean);
  const result = new Set();
  initials.forEach((i) => finals.forEach((f) => result.add(i + f)));
  console.log(`<cartesian name="${name}">:`, [...result]);
  namedSets.set(name, result);
}

// <syllableset name="syl1" set="@syl1raw" exclude="pe tei"></syllableset>
// — (set ∪ include) − exclude, written to `name`. All three attributes
// are optional (missing = empty); excluding something not present is not
// an error. Each attribute's value may be literal syllables or one or
// more @name references, but never a mix of the two within one attribute.
function applySyllableSet(el, namedSets) {
  const name = el.getAttribute('name');
  if (!name) throw new Error('<syllableset> is missing a name attribute');
  const base = resolveSetAttr(el.getAttribute('set'), namedSets);
  const include = resolveSetAttr(el.getAttribute('include'), namedSets);
  const exclude = resolveSetAttr(el.getAttribute('exclude'), namedSets);
  const result = new Set([...base, ...include]);
  exclude.forEach((x) => result.delete(x));
  console.log(`<syllableset name="${name}">:`, [...result]);
  namedSets.set(name, result);
}

// Builds a topic's named-set registry from <cartesian>/<syllableset> tags
// living in its preamble, processed in document order so a later
// definition can reference an earlier one's name. Any problem throws —
// deliberately: a broken preamble means the whole topic can't be trusted
// to hydrate correctly, so the whole topic load fails rather than
// silently showing broken quizzes on some of its pages.
function buildNamedSets(preamble) {
  const namedSets = new Map();
  const container = document.createElement('div');
  container.innerHTML = preamble;
  Array.from(container.children).forEach((el) => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'cartesian') applyCartesian(el, namedSets);
    else if (tag === 'syllableset') applySyllableSet(el, namedSets);
  });
  return namedSets;
}

// <include src="help/dictation.md" hideable="visible"></include> — pasted
// in as the text of src (relative to the including file) before marked
// renders the section, so markdown and tags in it work as if written in
// place, set off by blank lines as a block of its own. Done per section,
// after splitPages, so a "## " in an included file is only a heading and
// its <cartesian>s never reach the preamble.
// hideable="visible", "fresh" or both (either order) adds those attributes
// to every <hideable> in the included file, which by convention leaves
// them off itself. One level only: an <include> in an included file is an
// error, as is a file that can't be loaded.
const INCLUDE_TAG = /<include\b[^>]*>\s*<\/include>/gi;
const includeCache = new Map();

function fetchInclude(url) {
  if (!includeCache.has(url)) {
    includeCache.set(url, fetch(url).then((res) => {
      if (!res.ok) throw new Error(`can't load ${url}`);
      return res.text();
    }));
  }
  return includeCache.get(url);
}

// Same look as renderTagError, but as markdown-safe text, since includes
// are resolved before there's any element to replace.
function tagErrorHtml(tagText, message) {
  const span = document.createElement('span');
  span.className = 'tag-error';
  span.textContent = `${tagText} [${message}]`;
  return span.outerHTML;
}

// <instructions src="initialfinal"></instructions> — shorthand, expanded
// as text just before includes are resolved, for
//
//   <hideable show="show instructions" hide="hide instructions"><include src="help/initialfinal.md"></include></hideable>
//
// (help/ relative to the lesson, as with <include>). src is required; the
// only other attribute is boolean visible, passed on to the <hideable>.
const INSTRUCTIONS_TAG = /<instructions\b[^>]*>\s*<\/instructions>/gi;

function expandInstructions(rawBody) {
  return rawBody.replace(INSTRUCTIONS_TAG, (tagText) => {
    const holder = document.createElement('div');
    holder.innerHTML = tagText;
    const el = holder.firstElementChild;
    const src = el.getAttribute('src');
    if (!src) return tagErrorHtml(tagText, 'instructions needs a src attribute');
    const visible = el.hasAttribute('visible');
    if (el.attributes.length > (visible ? 2 : 1)) {
      return tagErrorHtml(tagText, 'instructions takes only src and visible');
    }
    return `<hideable${visible ? ' visible' : ''}`
      + ' show="show instructions" hide="hide instructions">'
      + `<include src="help/${src}.md"></include></hideable>`;
  });
}

async function resolveIncludes(rawBody, file) {
  rawBody = expandInstructions(rawBody);
  const tags = rawBody.match(INCLUDE_TAG) || [];
  const base = new URL(`${LESSONS_DIR}/${file}`, location.href);
  const replacements = await Promise.all(tags.map(async (tagText) => {
    const holder = document.createElement('div');
    holder.innerHTML = tagText;
    const el = holder.firstElementChild;
    const src = el.getAttribute('src');
    if (!src) return tagErrorHtml(tagText, 'include needs a src attribute');
    const hideable = el.getAttribute('hideable');
    const passed = (hideable || '').split(/\s+/).filter(Boolean);
    if (hideable !== null
      && (passed.length === 0 || !passed.every((attr) => attr === 'visible' || attr === 'fresh'))) {
      return tagErrorHtml(tagText, 'hideable can only be "visible", "fresh" or both');
    }
    let text;
    try {
      text = await fetchInclude(new URL(src, base).href);
    } catch {
      return tagErrorHtml(tagText, `can't load ${src}`);
    }
    text = text.replace(/[ \t]+$/gm, '');
    text = text.replace(INCLUDE_TAG, (inner) => tagErrorHtml(inner, 'an included file can\'t include another'));
    text = text.replace(INSTRUCTIONS_TAG, (inner) => tagErrorHtml(inner, 'an included file can\'t include instructions'));
    if (passed.length > 0) {
      const attrs = [...new Set(passed)].join(' ');
      text = text.replace(/<hideable\b/gi, `<hideable ${attrs}`);
    }
    // Blank lines around it make the include its own block: without them,
    // an <include> right under another tag joins that tag's paragraph, and
    // the paragraph's </p> would close a <hideable> it opens early.
    return `\n\n${text}\n\n`;
  }));
  let i = 0;
  return rawBody.replace(INCLUDE_TAG, () => replacements[i++]);
}

// Fetched, split, and rendered through marked.js exactly once per file;
// the cache holds the promise itself (not just its resolved value) so two
// clicks before the first fetch finishes don't trigger a second one. A
// rejected promise (a broken preamble) stays cached as rejected — a
// genuinely broken topic doesn't get retried into working.
const topicCache = new Map();

function loadTopic(file) {
  if (!topicCache.has(file)) {
    const promise = fetch(`${LESSONS_DIR}/${file}`)
      .then((res) => res.text())
      .then(async (text) => {
        // Trailing spaces are dropped before anything else sees the file:
        // markdown would turn two at the end of a line into a hidden line
        // break, an easy accident for a writer who puts two spaces after a
        // sentence. A line break is written with a backslash instead.
        const raw = text.replace(/[ \t]+$/gm, '');
        const { preamble, pages } = splitPages(raw);
        const namedSets = buildNamedSets(preamble);
        return {
          namedSets,
          pages: await Promise.all(pages.map(async (page) => ({
            title: page.title,
            html: marked.parse(await resolveIncludes(page.rawBody, file)),
          }))),
        };
      });
    topicCache.set(file, promise);
  }
  return topicCache.get(file);
}

// The currently-displayed section's nav entry, highlighted so a learner
// can tell which syllables a listening-practice page is testing without
// the (visually identical) page content alone giving it away.
let activePageItem = null;

function setActivePage(pageItem) {
  if (activePageItem) activePageItem.classList.remove('active');
  activePageItem = pageItem;
  if (activePageItem) activePageItem.classList.add('active');
}

// Each section's last scroll position in the lessons panel, keyed by its
// nav entry, so going back to a section returns to where the learner left
// it, and a section never visited before starts at the top. Saved before
// the panel's content is replaced, since a shorter new page would clamp it.
const scrollPositions = new WeakMap();

function saveScrollPosition(content) {
  if (activePageItem) scrollPositions.set(activePageItem, content.parentElement.scrollTop);
}

// Each section's last-focused element, keyed the same way, so coming back
// to a quiz part way through puts the cursor back in its answer box (the
// box keeps its own cursor position). Only a kept widget (see keepWidget)
// is the same element on return, so anything else is skipped.
const lastFocus = new WeakMap();

function restoreFocus(content, pageItem) {
  const el = lastFocus.get(pageItem);
  if (el && content.contains(el)) el.focus({ preventScroll: true });
}

function renderPageList(pageList, content, topic) {
  topic.pages.forEach((page) => {
    const kept = { initialfinal: [], ifspelltest: [], initialtest: [], dictation: [], hideable: [] };
    const pageItem = document.createElement('div');
    pageItem.className = 'lessons-page';
    pageItem.textContent = page.title;
    pageItem.addEventListener('click', () => {
      saveScrollPosition(content);
      content.innerHTML = page.html;
      hydratePage(content, topic.namedSets, kept);
      setActivePage(pageItem);
      content.parentElement.scrollTop = scrollPositions.get(pageItem) ?? 0;
      restoreFocus(content, pageItem);
    });
    pageList.appendChild(pageItem);
  });
}

// Scrolls a just-expanded topic's section list into view, so a topic near
// the bottom of the toc doesn't open below the fold. If the topic and all
// its sections fit, the scroll stops as soon as the last section is
// visible; if not, the topic title goes to the top instead.
function revealTopic(topicItem, pageList) {
  if (pageList.hidden) return;
  const panel = topicItem.closest('#toc-panel');
  const height = pageList.getBoundingClientRect().bottom
    - topicItem.getBoundingClientRect().top;
  if (height <= panel.clientHeight && pageList.lastElementChild) {
    pageList.lastElementChild.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  } else {
    topicItem.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
}

function renderTopicList(nav, content, entries) {
  entries.forEach(({ file, title }) => {
    const topicItem = document.createElement('div');
    topicItem.className = 'lessons-topic';
    topicItem.textContent = title;

    const pageList = document.createElement('div');
    pageList.className = 'lessons-page-list';
    pageList.hidden = true;

    topicItem.addEventListener('click', () => {
      if (pageList.children.length === 0) {
        loadTopic(file)
          .then((topic) => renderPageList(pageList, content, topic))
          .catch((err) => {
            pageList.textContent = `Preamble failed: ${err.message}`;
            pageList.classList.add('tag-error');
          })
          .then(() => revealTopic(topicItem, pageList));
      }
      pageList.hidden = !pageList.hidden;
      if (!pageList.hidden && pageList.children.length > 0) revealTopic(topicItem, pageList);
      if (pageList.hidden && activePageItem && pageList.contains(activePageItem)) {
        saveScrollPosition(content);
        content.innerHTML = '';
        setActivePage(null);
      }
    });

    nav.append(topicItem, pageList);
  });
}

function createLessonsPanel() {
  const toggle = document.createElement('button');
  toggle.id = 'lessons-toggle';
  toggle.type = 'button';
  toggle.textContent = 'Lessons';

  // Two separate docked panels, not one panel split internally: the toc
  // sits in its own bordered box immediately to the left of the content
  // viewport, matching the old prototype's two-pane window layout.
  const tocPanel = document.createElement('aside');
  tocPanel.id = 'toc-panel';
  tocPanel.hidden = true;

  const nav = document.createElement('nav');
  nav.className = 'lessons-nav';
  tocPanel.append(nav);

  const contentPanel = document.createElement('aside');
  contentPanel.id = 'lessons-panel';
  contentPanel.hidden = true;

  const content = document.createElement('div');
  content.className = 'lessons-content';
  contentPanel.append(content);
  content.addEventListener('focusin', (e) => {
    if (activePageItem) lastFocus.set(activePageItem, e.target);
  });

  let opened = false;
  toggle.addEventListener('click', () => {
    opened = !opened;
    tocPanel.hidden = !opened;
    contentPanel.hidden = !opened;
    toggle.textContent = opened ? 'Close' : 'Lessons';
    if (opened && nav.children.length === 0) {
      loadManifest().then((entries) => renderTopicList(nav, content, entries));
    }
  });

  document.body.append(toggle, tocPanel, contentPanel);
}

createLessonsPanel();

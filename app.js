(() => {
  const STORAGE_KEY = 'greVocabPodcastState';
  const WORD_PAUSE_MS = 500;
  const NEXT_PAUSE_MS = 800;

  const els = {
    viewGrid: document.getElementById('viewGrid'),
    viewList: document.getElementById('viewList'),
    viewPlayer: document.getElementById('viewPlayer'),

    gridTotal: document.getElementById('gridTotal'),
    allWordsBtn: document.getElementById('allWordsBtn'),
    allWordsCount: document.getElementById('allWordsCount'),
    letterGrid: document.getElementById('letterGrid'),

    backToGridBtn: document.getElementById('backToGridBtn'),
    listLetterTitle: document.getElementById('listLetterTitle'),
    listCount: document.getElementById('listCount'),
    playLetterBtn: document.getElementById('playLetterBtn'),
    wordList: document.getElementById('wordList'),

    backToListBtn: document.getElementById('backToListBtn'),
    wordRow: document.getElementById('wordRow'),
    spellingRow: document.getElementById('spellingRow'),
    definitionRow: document.getElementById('definitionRow'),
    wordDisplay: document.getElementById('wordDisplay'),
    spellingDisplay: document.getElementById('spellingDisplay'),
    definitionDisplay: document.getElementById('definitionDisplay'),
    progressText: document.getElementById('progressText'),
    progressFill: document.getElementById('progressFill'),
    playPauseBtn: document.getElementById('playPauseBtn'),
    prevBtn: document.getElementById('prevBtn'),
    nextBtn: document.getElementById('nextBtn'),
    shuffleToggle: document.getElementById('shuffleToggle'),
    repeatToggle: document.getElementById('repeatToggle'),
    speedSlider: document.getElementById('speedSlider'),
    speedValue: document.getElementById('speedValue'),
    voiceSelect: document.getElementById('voiceSelect'),
    visibilityBanner: document.getElementById('visibilityBanner'),
  };

  let words = [];
  let voices = [];
  let letterRanges = new Map(); // letter -> { start, end } (end exclusive), contiguous slice of `words`
  let viewingLetter = null; // letter currently shown in the list view

  let scope = { type: 'all' }; // or { type: 'letter', letter: 'B' }

  let state = {
    order: [],
    index: 0,
    shuffle: false,
    repeat: false,
    rate: 1,
    voiceURI: null,
  };

  let playing = false;
  let generation = 0; // invalidates stale async speech chains after skip/pause/toggle
  let wasPlayingBeforeHidden = false;

  function alphaKey(word) {
    const firstVariant = word.split(' or ')[0].trim().toLowerCase();
    return firstVariant.normalize('NFKD').replace(/[̀-ͯ]/g, '');
  }

  function sortWordsAlphabetically() {
    words.sort((a, b) => alphaKey(a.word).localeCompare(alphaKey(b.word)));
  }

  function computeLetterRanges() {
    letterRanges = new Map();
    words.forEach((w, i) => {
      const letter = alphaKey(w.word).charAt(0).toUpperCase();
      if (!letter || letter < 'A' || letter > 'Z') return;
      if (!letterRanges.has(letter)) {
        letterRanges.set(letter, { start: i, end: i + 1 });
      } else {
        letterRanges.get(letter).end = i + 1;
      }
    });
  }

  function scopeIndicesFor(s) {
    if (s.type === 'letter') {
      const range = letterRanges.get(s.letter);
      if (!range) return [];
      return Array.from({ length: range.end - range.start }, (_, i) => range.start + i);
    }
    return Array.from({ length: words.length }, (_, i) => i);
  }

  function scopesEqual(a, b) {
    return a.type === b.type && (a.type !== 'letter' || a.letter === b.letter);
  }

  function spellOutLetters(word) {
    return word.split(' or ')[0].trim().replace(/[^\p{L}]/gu, '').split('');
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (typeof saved.shuffle === 'boolean') state.shuffle = saved.shuffle;
      if (typeof saved.repeat === 'boolean') state.repeat = saved.repeat;
      if (typeof saved.rate === 'number') state.rate = saved.rate;
      if (typeof saved.voiceURI === 'string' || saved.voiceURI === null) state.voiceURI = saved.voiceURI;

      let savedScope = { type: 'all' };
      if (saved.scope && saved.scope.type === 'letter' && letterRanges.has(saved.scope.letter)) {
        savedScope = { type: 'letter', letter: saved.scope.letter };
      }
      const expectedLength = scopeIndicesFor(savedScope).length;
      if (Array.isArray(saved.order) && saved.order.length === expectedLength && expectedLength > 0) {
        scope = savedScope;
        state.order = saved.order;
        if (typeof saved.index === 'number' && saved.index >= 0 && saved.index < state.order.length) {
          state.index = saved.index;
        }
      }
    } catch (e) {
      // ignore corrupt storage
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      order: state.order,
      index: state.index,
      shuffle: state.shuffle,
      repeat: state.repeat,
      rate: state.rate,
      voiceURI: state.voiceURI,
      scope,
    }));
  }

  function shuffleArray(arr, keepFirstValue) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    if (keepFirstValue !== undefined) {
      const pos = copy.indexOf(keepFirstValue);
      if (pos > 0) {
        [copy[0], copy[pos]] = [copy[pos], copy[0]];
      }
    }
    return copy;
  }

  function rebuildOrder(keepCurrentWord) {
    const currentWordIndex = state.order.length ? state.order[state.index] : undefined;
    const base = scopeIndicesFor(scope);
    if (state.shuffle) {
      state.order = shuffleArray(base, keepCurrentWord ? currentWordIndex : undefined);
    } else {
      state.order = base;
    }
    state.index = (keepCurrentWord && currentWordIndex !== undefined)
      ? Math.max(0, state.order.indexOf(currentWordIndex))
      : 0;
  }

  function currentWord() {
    return words[state.order[state.index]];
  }

  function updateProgressUI() {
    const pos = state.index + 1;
    els.progressText.textContent = `${pos} / ${state.order.length}`;
    els.progressFill.style.width = `${(pos / state.order.length) * 100}%`;
  }

  function renderSpellingTiles(word) {
    els.spellingDisplay.innerHTML = '';
    spellOutLetters(word).forEach((ch) => {
      const tile = document.createElement('span');
      tile.className = 'tile';
      tile.textContent = ch.toUpperCase();
      els.spellingDisplay.appendChild(tile);
    });
  }

  function renderWord(highlight) {
    const w = currentWord();
    els.wordDisplay.textContent = w.word;
    renderSpellingTiles(w.word);
    els.definitionDisplay.textContent = w.definition;
    els.wordRow.classList.toggle('speaking', highlight === 'word');
    els.spellingRow.classList.toggle('speaking', highlight === 'spelling');
    els.definitionRow.classList.toggle('speaking', highlight === 'definition');
    updateProgressUI();
  }

  function setPlayingUI(isPlaying) {
    playing = isPlaying;
    els.playPauseBtn.textContent = isPlaying ? '⏸' : '▶';
    els.playPauseBtn.setAttribute('aria-label', isPlaying ? 'Pause' : 'Play');
  }

  function speak(text, myGen) {
    return new Promise((resolve) => {
      if (myGen !== generation) return resolve();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = state.rate;
      const voice = voices.find((v) => v.voiceURI === state.voiceURI);
      if (voice) utter.voice = voice;
      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      speechSynthesis.speak(utter);
    });
  }

  // Spells the word aloud, lighting up each flap tile as it's spoken. Uses
  // real TTS word-boundary events when the browser fires them, and falls
  // back to an evenly-paced timer otherwise.
  function speakSpelled(word, myGen) {
    const letters = spellOutLetters(word);
    const tiles = Array.from(els.spellingDisplay.children);
    if (!letters.length) return Promise.resolve();

    return new Promise((resolve) => {
      if (myGen !== generation) return resolve();
      const text = `${letters.join('. ')}.`;
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = state.rate;
      const voice = voices.find((v) => v.voiceURI === state.voiceURI);
      if (voice) utter.voice = voice;

      let idx = 0;
      let usingBoundary = false;
      let fallbackTimer = null;

      const activate = (i) => {
        if (myGen !== generation) return;
        tiles.forEach((tile, ti) => tile.classList.toggle('active', ti === i));
      };

      const clearFallback = () => {
        if (fallbackTimer) {
          clearInterval(fallbackTimer);
          fallbackTimer = null;
        }
      };

      utter.onboundary = (e) => {
        if (myGen !== generation || e.name === 'sentence') return;
        usingBoundary = true;
        clearFallback();
        if (idx < letters.length) activate(idx);
        idx += 1;
      };

      utter.onstart = () => {
        setTimeout(() => {
          if (usingBoundary || myGen !== generation) return;
          const perLetterMs = Math.max(200, 420 / state.rate);
          fallbackTimer = setInterval(() => {
            if (myGen !== generation || idx >= letters.length) {
              clearFallback();
              return;
            }
            activate(idx);
            idx += 1;
          }, perLetterMs);
        }, 250);
      };

      utter.onend = () => {
        clearFallback();
        tiles.forEach((tile) => tile.classList.remove('active'));
        resolve();
      };
      utter.onerror = () => {
        clearFallback();
        resolve();
      };
      speechSynthesis.speak(utter);
    });
  }

  async function playLoop(myGen) {
    while (playing && myGen === generation) {
      const w = currentWord();
      const spokenWord = w.word.split(' or ')[0].trim();

      renderWord('word');
      await speak(spokenWord, myGen);
      if (myGen !== generation) return;

      await new Promise((r) => setTimeout(r, WORD_PAUSE_MS));
      if (myGen !== generation) return;

      renderWord('spelling');
      await speakSpelled(w.word, myGen);
      if (myGen !== generation) return;

      await new Promise((r) => setTimeout(r, WORD_PAUSE_MS));
      if (myGen !== generation) return;

      renderWord('definition');
      await speak(w.definition, myGen);
      if (myGen !== generation) return;

      await new Promise((r) => setTimeout(r, NEXT_PAUSE_MS));
      if (myGen !== generation) return;

      const atEnd = state.index >= state.order.length - 1;
      if (atEnd) {
        if (state.repeat) {
          rebuildOrder(false);
        } else {
          setPlayingUI(false);
          saveState();
          return;
        }
      } else {
        state.index += 1;
      }
      saveState();
    }
  }

  function startPlayback() {
    speechSynthesis.cancel();
    generation += 1;
    const myGen = generation;
    setPlayingUI(true);
    playLoop(myGen);
  }

  function stopPlayback() {
    generation += 1;
    speechSynthesis.cancel();
    setPlayingUI(false);
    if (state.order.length) renderWord(null);
    saveState();
  }

  function togglePlayPause() {
    if (playing) {
      stopPlayback();
    } else {
      startPlayback();
    }
  }

  function goTo(delta) {
    generation += 1;
    speechSynthesis.cancel();
    const wasPlaying = playing;
    let newIndex = state.index + delta;
    if (newIndex < 0) {
      newIndex = state.repeat ? state.order.length - 1 : 0;
    } else if (newIndex >= state.order.length) {
      if (state.repeat) {
        rebuildOrder(false);
        newIndex = 0;
      } else {
        newIndex = state.order.length - 1;
      }
    }
    state.index = newIndex;
    renderWord(null);
    saveState();
    if (wasPlaying) {
      startPlayback();
    }
  }

  // ---- Navigation between the letter grid, a letter's word list, and the player ----

  function showView(view) {
    els.viewGrid.hidden = view !== 'grid';
    els.viewList.hidden = view !== 'list';
    els.viewPlayer.hidden = view !== 'player';
  }

  function renderGrid() {
    els.gridTotal.textContent = `${words.length} words`;
    els.allWordsCount.textContent = `${words.length}`;
    els.letterGrid.innerHTML = '';
    for (let i = 0; i < 26; i++) {
      const letter = String.fromCharCode(65 + i);
      const range = letterRanges.get(letter);
      const count = range ? range.end - range.start : 0;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'letter-tile';
      btn.setAttribute('role', 'listitem');
      btn.disabled = count === 0;

      const letterSpan = document.createElement('span');
      letterSpan.textContent = letter;
      const countSpan = document.createElement('span');
      countSpan.className = 'count';
      countSpan.textContent = String(count);
      btn.append(letterSpan, countSpan);

      if (count > 0) {
        btn.addEventListener('click', () => {
          renderLetterList(letter);
          showView('list');
        });
      }
      els.letterGrid.appendChild(btn);
    }
  }

  function renderLetterList(letter) {
    viewingLetter = letter;
    const range = letterRanges.get(letter);
    const count = range.end - range.start;
    els.listLetterTitle.textContent = letter;
    els.listCount.textContent = `${count} word${count === 1 ? '' : 's'}`;
    els.wordList.innerHTML = '';
    for (let i = range.start; i < range.end; i++) {
      const w = words[i];
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';

      const wordSpan = document.createElement('span');
      wordSpan.className = 'w';
      wordSpan.textContent = w.word;
      const defSpan = document.createElement('span');
      defSpan.className = 'd';
      defSpan.textContent = w.definition;
      btn.append(wordSpan, defSpan);

      btn.addEventListener('click', () => openPlayer({ type: 'letter', letter }, i));
      li.appendChild(btn);
      els.wordList.appendChild(li);
    }
  }

  function enterScope(newScope, startGlobalIndex) {
    const isSame = scopesEqual(scope, newScope);
    scope = newScope;
    if (startGlobalIndex !== undefined) {
      rebuildOrder(false);
      const pos = state.order.indexOf(startGlobalIndex);
      state.index = pos >= 0 ? pos : 0;
    } else if (!isSame || !state.order.length) {
      rebuildOrder(false);
    }
  }

  function openPlayer(newScope, startGlobalIndex) {
    stopPlayback();
    enterScope(newScope, startGlobalIndex);
    showView('player');
    renderWord(null);
    saveState();
    startPlayback();
  }

  function initNav() {
    els.allWordsBtn.addEventListener('click', () => openPlayer({ type: 'all' }));

    els.backToGridBtn.addEventListener('click', () => showView('grid'));

    els.playLetterBtn.addEventListener('click', () => {
      if (viewingLetter) openPlayer({ type: 'letter', letter: viewingLetter });
    });

    els.backToListBtn.addEventListener('click', () => {
      stopPlayback();
      if (scope.type === 'letter') {
        renderLetterList(scope.letter);
        showView('list');
      } else {
        showView('grid');
      }
    });
  }

  function populateVoiceList() {
    voices = speechSynthesis.getVoices();
    if (!voices.length) return;

    const previousValue = els.voiceSelect.value || state.voiceURI;
    els.voiceSelect.innerHTML = '';
    voices.forEach((v) => {
      const opt = document.createElement('option');
      opt.value = v.voiceURI;
      opt.textContent = `${v.name} (${v.lang})`;
      els.voiceSelect.appendChild(opt);
    });

    if (state.voiceURI && voices.some((v) => v.voiceURI === state.voiceURI)) {
      els.voiceSelect.value = state.voiceURI;
    } else if (previousValue && voices.some((v) => v.voiceURI === previousValue)) {
      els.voiceSelect.value = previousValue;
    } else {
      state.voiceURI = voices[0].voiceURI;
      els.voiceSelect.value = state.voiceURI;
      saveState();
    }
  }

  function initControls() {
    els.playPauseBtn.addEventListener('click', togglePlayPause);
    els.prevBtn.addEventListener('click', () => goTo(-1));
    els.nextBtn.addEventListener('click', () => goTo(1));

    els.shuffleToggle.checked = state.shuffle;
    els.shuffleToggle.addEventListener('change', () => {
      state.shuffle = els.shuffleToggle.checked;
      rebuildOrder(true);
      renderWord(null);
      saveState();
      if (playing) startPlayback();
    });

    els.repeatToggle.checked = state.repeat;
    els.repeatToggle.addEventListener('change', () => {
      state.repeat = els.repeatToggle.checked;
      saveState();
    });

    els.speedSlider.value = String(state.rate);
    els.speedValue.textContent = `${state.rate.toFixed(1)}×`;
    els.speedSlider.addEventListener('input', () => {
      state.rate = parseFloat(els.speedSlider.value);
      els.speedValue.textContent = `${state.rate.toFixed(1)}×`;
      saveState();
    });

    els.voiceSelect.addEventListener('change', () => {
      state.voiceURI = els.voiceSelect.value;
      saveState();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        wasPlayingBeforeHidden = playing;
      } else if (document.visibilityState === 'visible') {
        els.visibilityBanner.hidden = false;
        if (wasPlayingBeforeHidden && !playing && !els.viewPlayer.hidden) {
          startPlayback();
        }
      }
    });
  }

  async function init() {
    const res = await fetch('./words.json');
    words = await res.json();
    sortWordsAlphabetically();
    computeLetterRanges();

    console.log(`GRE Vocab Podcast: loaded ${words.length} words`);
    if (words.length) {
      console.log('First word:', words[0]);
      console.log('Last word:', words[words.length - 1]);
    }

    loadState();

    initNav();
    initControls();
    renderGrid();
    showView('grid');

    speechSynthesis.addEventListener('voiceschanged', populateVoiceList);
    populateVoiceList();
  }

  init();
})();

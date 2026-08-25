(() => {
  const STORAGE_KEY = 'greVocabPodcastState';
  const WORD_PAUSE_MS = 500;
  const NEXT_PAUSE_MS = 800;

  const els = {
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

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (typeof saved.shuffle === 'boolean') state.shuffle = saved.shuffle;
      if (typeof saved.repeat === 'boolean') state.repeat = saved.repeat;
      if (typeof saved.rate === 'number') state.rate = saved.rate;
      if (typeof saved.voiceURI === 'string' || saved.voiceURI === null) state.voiceURI = saved.voiceURI;
      if (Array.isArray(saved.order) && saved.order.length === words.length) {
        state.order = saved.order;
      }
      if (typeof saved.index === 'number' && saved.index >= 0 && saved.index < words.length) {
        state.index = saved.index;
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
    }));
  }

  function alphaKey(word) {
    const firstVariant = word.split(' or ')[0].trim().toLowerCase();
    return firstVariant.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  }

  function sortWordsAlphabetically() {
    words.sort((a, b) => alphaKey(a.word).localeCompare(alphaKey(b.word)));
  }

  function spellOutLetters(word) {
    return word.split(' or ')[0].trim().replace(/[^\p{L}]/gu, '').split('');
  }

  function shuffledIndices(n, keepFirst) {
    const arr = Array.from({ length: n }, (_, i) => i);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    if (keepFirst !== undefined) {
      const pos = arr.indexOf(keepFirst);
      if (pos > 0) {
        [arr[0], arr[pos]] = [arr[pos], arr[0]];
      }
    }
    return arr;
  }

  function sequentialIndices(n) {
    return Array.from({ length: n }, (_, i) => i);
  }

  function rebuildOrder(keepCurrentWord) {
    const currentWordIndex = state.order.length ? state.order[state.index] : 0;
    if (state.shuffle) {
      state.order = shuffledIndices(words.length, keepCurrentWord ? currentWordIndex : undefined);
    } else {
      state.order = sequentialIndices(words.length);
    }
    state.index = keepCurrentWord ? Math.max(0, state.order.indexOf(currentWordIndex)) : 0;
  }

  function currentWord() {
    return words[state.order[state.index]];
  }

  function updateProgressUI() {
    const overallPos = state.order[state.index] + 1;
    els.progressText.textContent = `${overallPos} / ${words.length}`;
    els.progressFill.style.width = `${(overallPos / words.length) * 100}%`;
  }

  function renderWord(highlight) {
    const w = currentWord();
    els.wordDisplay.textContent = w.word;
    els.spellingDisplay.textContent = spellOutLetters(w.word).join('-').toUpperCase();
    els.definitionDisplay.textContent = w.definition;
    els.wordDisplay.classList.toggle('speaking', highlight === 'word');
    els.spellingDisplay.classList.toggle('speaking', highlight === 'spelling');
    els.definitionDisplay.classList.toggle('speaking', highlight === 'definition');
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
      await speak(spellOutLetters(w.word).join('. '), myGen);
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
    renderWord(null);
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
    els.speedValue.textContent = `${state.rate.toFixed(1)}x`;
    els.speedSlider.addEventListener('input', () => {
      state.rate = parseFloat(els.speedSlider.value);
      els.speedValue.textContent = `${state.rate.toFixed(1)}x`;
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
        if (wasPlayingBeforeHidden && !playing) {
          startPlayback();
        }
      }
    });
  }

  async function init() {
    const res = await fetch('./words.json');
    words = await res.json();
    sortWordsAlphabetically();

    console.log(`GRE Vocab Podcast: loaded ${words.length} words`);
    if (words.length) {
      console.log('First word:', words[0]);
      console.log('Last word:', words[words.length - 1]);
    }

    loadState();
    if (!state.order.length) {
      rebuildOrder(false);
    }

    initControls();
    renderWord(null);

    speechSynthesis.addEventListener('voiceschanged', populateVoiceList);
    populateVoiceList();
  }

  init();
})();

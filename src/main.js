async function boot() {
  // Update the service worker before loading modules so a previous cache cannot
  // keep an older game build active after a GitHub Pages deployment.
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      const registration = await navigator.serviceWorker.register('./service-worker.js', {
        updateViaCache: 'none'
      });
      await registration.update();
      const updatedWorker = registration.installing || registration.waiting;
      if (updatedWorker) {
        await new Promise(resolve => {
          if (updatedWorker.state === 'activated' || updatedWorker.state === 'redundant') {
            resolve();
            return;
          }
          updatedWorker.addEventListener('statechange', () => {
            if (updatedWorker.state === 'activated' || updatedWorker.state === 'redundant') resolve();
          });
        });
      }
      await navigator.serviceWorker.ready;
    } catch (error) {
      console.warn('Offline cache unavailable:', error);
    }
  }

  const [{ GameRenderer }, { Input }, { HUD }, { Game }, { CONFIG }, { VehicleShowcase }] = await Promise.all([
    import('./renderer.js'),
    import('./input.js'),
    import('./hud.js'),
    import('./game.js'),
    import('./config.js'),
    import('./ui/VehicleShowcase.js')
  ]);

  const container = document.getElementById('game');
  const renderer = new GameRenderer(container);
  const hud = new HUD();
  const input = new Input();
  const game = new Game(renderer, hud, input);
  const $ = id => document.getElementById(id);
  const showcase = new VehicleShowcase(renderer);
  renderer.setShowcase(showcase);
  const qualitySelect = $('graphics-quality');
  const qualityDescription = $('quality-description');
  const qualityDescriptions = {
    AUTO: 'Automatically adjusts render resolution to maintain smooth performance.',
    HIGH: 'Uses full render resolution. Best image quality; may reduce frame rate on older phones.',
    LOW: 'Uses reduced render resolution to prioritize frame rate and battery efficiency.'
  };
  let savedQuality = 'AUTO';
  try {
    const storedQuality = localStorage.getItem('neon-run-quality');
    if (['AUTO', 'HIGH', 'LOW'].includes(storedQuality)) savedQuality = storedQuality;
  } catch {}
  renderer.setQuality(savedQuality);
  document.documentElement.classList.toggle('low-quality', savedQuality === 'LOW');
  qualitySelect.value = savedQuality;
  qualityDescription.textContent = qualityDescriptions[savedQuality];
  const lockedInToggle = $('locked-in-toggle');
  const reducedMotionToggle = $('reduced-motion-toggle');
  lockedInToggle.checked = game.lockedInEnabled;
  reducedMotionToggle.checked = game.reducedMotion;
  game.setReducedMotion(game.reducedMotion);
  lockedInToggle.addEventListener('change', () => game.setLockedInEnabled(lockedInToggle.checked));
  reducedMotionToggle.addEventListener('change', () => game.setReducedMotion(reducedMotionToggle.checked));
  $('loading').style.display = 'none';

  let last = performance.now();
  let accumulator = 0;

  async function startGame(button, mode) {
    button.disabled = true;
    try {
      if (mode !== 'ENDLESS') game.setDifficulty($('difficulty').value);
      await game.start(mode);
      last = performance.now();
      accumulator = 0;
    } catch (error) {
      console.error('Unable to start game:', error);
      let message = $('start-error');
      if (!message) {
        message = document.createElement('p');
        message.id = 'start-error';
        message.setAttribute('role', 'alert');
        message.style.color = '#ff9a9a';
        $('start').querySelector('div').append(message);
      }
      message.textContent = 'Unable to start. Check audio availability and try again.';
    } finally {
      button.disabled = false;
    }
  }

  let settingsReturnScreen = 'start';
  function openSettings(returnScreen) {
    settingsReturnScreen = returnScreen;
    $(returnScreen).classList.add('hidden');
    $('settings').classList.remove('hidden');
  }
  function closeSettings() {
    $('settings').classList.add('hidden');
    $(settingsReturnScreen).classList.remove('hidden');
  }
  // iOS Safari can fail to synthesize a click for controls inside a
  // full-screen touch-action:none game surface. Activate settings directly
  // on touchend, while retaining click for mouse, keyboard and assistive input.
  function bindSettingsButton(id, action) {
    const button = $(id);
    button.addEventListener('click', action);
    button.addEventListener('touchend', event => {
      event.preventDefault();
      action();
    }, { passive: false });
  }
  function openVehicleSelection() {
    $('start').classList.add('hidden');
    $('vehicle-showcase').classList.remove('hidden');
    $('game').classList.add('vehicle-showcase-active');
    showcase.show();
  }
  function closeVehicleSelection() {
    showcase.hide();
    $('game').classList.remove('vehicle-showcase-active');
    $('vehicle-showcase').classList.add('hidden');
    $('start').classList.remove('hidden');
  }
  bindSettingsButton('vehicle-selection-button', openVehicleSelection);
  bindSettingsButton('vehicle-showcase-back', closeVehicleSelection);
  bindSettingsButton('showcase-hint-dismiss', () => showcase.setHintVisible(false));
  bindSettingsButton('showcase-hint-open', () => showcase.setHintVisible(true));
  bindSettingsButton('open-settings', () => openSettings('start'));
  bindSettingsButton('pause-settings', () => openSettings('paused'));
  bindSettingsButton('settings-back', closeSettings);
  qualitySelect.addEventListener('change', () => {
    const quality = ['AUTO', 'HIGH', 'LOW'].includes(qualitySelect.value) ? qualitySelect.value : 'AUTO';
    renderer.setQuality(quality);
    document.documentElement.classList.toggle('low-quality', quality === 'LOW');
    qualityDescription.textContent = qualityDescriptions[quality];
    try { localStorage.setItem('neon-run-quality', quality); } catch {}
  });

  $('start-button').addEventListener('click', () => startGame($('start-button'), CONFIG.MODE));
  $('endless-button').addEventListener('click', () => startGame($('endless-button'), 'ENDLESS'));
  $('bump-jump-button').addEventListener('click', () => startGame($('bump-jump-button'), 'BUMP_JUMP'));
  $('bump-jump-restart').addEventListener('click', () => startGame($('bump-jump-restart'), 'BUMP_JUMP'));
  $('bump-jump-title').addEventListener('click', () => game.returnToTitle());
  $('restart').addEventListener('click', () => startGame($('restart'), 'ENDLESS'));
  $('pause').addEventListener('click', () => {
    if (game.mode === 'running') game.pause();
    else if (game.mode === 'paused') {
      game.resume();
      last = performance.now();
      accumulator = 0;
    }
  });
  $('resume').addEventListener('click', () => {
    game.resume();
    last = performance.now();
    accumulator = 0;
  });
  $('mute').addEventListener('click', () => {
    game.audio.setMuted(!game.audio.muted);
    $('mute').setAttribute('aria-label', game.audio.muted ? 'Unmute audio' : 'Mute audio');
    game.audio.ui();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) game.pause();
    last = performance.now();
    accumulator = 0;
  });
  window.addEventListener('blur', () => input.clear());

  function frame(now) {
    requestAnimationFrame(frame);
    const raw = Math.min((now - last) / 1000, CONFIG.GAME.MAX_FRAME_DELTA);
    last = now;
    if (game.shouldTick()) {
      accumulator += raw;
      let steps = 0;
      while (accumulator >= CONFIG.GAME.FIXED_STEP && steps < 8) {
        game.update(CONFIG.GAME.FIXED_STEP);
        accumulator -= CONFIG.GAME.FIXED_STEP;
        steps++;
      }
    } else {
      accumulator = 0;
    }
    game.updateRealTime(now);
    if (showcase.active) showcase.update(raw);
    if (game.shouldRender()) {
      renderer.adapt(raw * 1000, raw);
      renderer.render();
    }
  }
  requestAnimationFrame(frame);
}

boot().catch(error => {
  console.error('Unable to initialize Neon Run:', error);
  const loading = document.getElementById('loading');
  if (loading) loading.textContent = 'UNABLE TO INITIALIZE GAME — RELOAD TO TRY AGAIN';
});

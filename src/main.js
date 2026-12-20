async function boot() {
  // Activate the service worker before loading the game module graph so the
  // same-origin modules and vendored Three.js files can be cached on first launch.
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

  const [{ GameRenderer }, { Input }, { HUD }, { Game }, { CONFIG }] = await Promise.all([
    import('./renderer.js'),
    import('./input.js'),
    import('./hud.js'),
    import('./game.js'),
    import('./config.js')
  ]);

  const container = document.getElementById('game');
  const renderer = new GameRenderer(container);
  const hud = new HUD();
  const input = new Input();
  const game = new Game(renderer, hud, input);
  const $ = id => document.getElementById(id);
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

  $('start-button').addEventListener('click', () => startGame($('start-button'), CONFIG.MODE));
  $('endless-button').addEventListener('click', () => startGame($('endless-button'), 'ENDLESS'));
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

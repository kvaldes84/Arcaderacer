// Central catalog for runtime audio assets. URLs remain local to the game
// repository so browser caching and the service worker own delivery.
export const MENU_MUSIC_FILE = 'Menu background.mp3';

export const RACE_MUSIC_FILES = Object.freeze([
  '80s Inspiration.mp3',
  '80s Vice.mp3',
  'Cyber Jump.mp3',
  'Lady of the 80s.mp3',
  'Night Synth.mp3',
  'Outrun.mp3',
  'Race music 2.mp3',
  'Race music.mp3'
]);

const audioUrl = filename => new URL('../../assets/audio/' + filename, import.meta.url);

export const AUDIO_ASSETS = Object.freeze({
  menuMusic: Object.freeze({
    id: 'menu-music',
    filename: MENU_MUSIC_FILE,
    url: audioUrl(MENU_MUSIC_FILE),
    mediaType: 'audio/mpeg'
  }),
  raceMusic: Object.freeze(RACE_MUSIC_FILES.map((filename, index) => Object.freeze({
    id: 'race-' + index,
    filename,
    url: audioUrl(filename),
    mediaType: 'audio/mpeg'
  })))
});

export function getAudioAsset(id) {
  if (AUDIO_ASSETS.menuMusic.id === id) return AUDIO_ASSETS.menuMusic;
  return AUDIO_ASSETS.raceMusic.find(asset => asset.id === id) || null;
}

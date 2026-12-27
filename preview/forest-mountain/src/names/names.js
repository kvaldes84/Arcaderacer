import { createRng } from '../rng/mulberry32.js';

const WORDS = Object.freeze([
  'Razor', 'Vanta', 'Blitz', 'Nova', 'Drift', 'Comet', 'Apex', 'Ember',
  'Onyx', 'Jett', 'Kairo', 'Riven', 'Echo', 'Sable', 'Nitro', 'Mako',
  'Axel', 'Viper', 'Flux', 'Rogue', 'Turbo', 'Frost', 'Havoc', 'Indigo',
  'Pixel', 'Rocket', 'Sonic', 'Storm', 'Talon', 'Vector', 'Wraith', 'Zinc'
]);

export function generateNames(count, rng = createRng(1)) {
  const available = WORDS.slice();
  const names = [];
  while (names.length < count && available.length) {
    const index = Math.floor(rng() * available.length);
    const name = available.splice(index, 1)[0].slice(0, 10);
    names.push(name);
  }
  if (names.length !== count) throw new Error('Not enough unique NPC names');
  return names;
}

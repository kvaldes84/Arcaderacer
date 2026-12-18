import {GameRenderer} from './renderer.js';
import {Input} from './input.js';
import {HUD} from './hud.js';
import {Game} from './game.js';
import {CONFIG} from './config.js';
const container=document.getElementById('game');const renderer=new GameRenderer(container);const hud=new HUD();const input=new Input();const game=new Game(renderer,hud,input);const $=id=>document.getElementById(id);
$('loading').style.display='none';
async function startGame(button){button.disabled=true;try{await game.start();last=performance.now();accumulator=0;}catch(error){console.error('Unable to start game:',error);let message=$('start-error');if(!message){message=document.createElement('p');message.id='start-error';message.setAttribute('role','alert');message.style.color='#ff9a9a';$('start').querySelector('div').append(message);}message.textContent='Unable to start. Check that audio is available, then try again.';}finally{button.disabled=false;}}
$('start-button').addEventListener('click',()=>startGame($('start-button')));
$('restart').addEventListener('click',()=>startGame($('restart')));
$('pause').addEventListener('click',()=>{if(game.mode==='running')game.pause();else if(game.mode==='paused'){game.resume();last=performance.now();accumulator=0;}});
$('resume').addEventListener('click',()=>{game.resume();last=performance.now();accumulator=0;});
$('mute').addEventListener('click',()=>{game.audio.setMuted(!game.audio.muted);$('mute').setAttribute('aria-label',game.audio.muted?'Unmute audio':'Mute audio');game.audio.ui();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)game.pause();last=performance.now();accumulator=0;});
window.addEventListener('blur',()=>input.clear());
let last=performance.now(),accumulator=0,frames=0;
function frame(now){requestAnimationFrame(frame);const raw=Math.min((now-last)/1000,CONFIG.GAME.MAX_FRAME_DELTA);last=now;if(game.mode==='running'){accumulator+=raw;let steps=0;while(accumulator>=CONFIG.GAME.FIXED_STEP&&steps<8){game.update(CONFIG.GAME.FIXED_STEP);accumulator-=CONFIG.GAME.FIXED_STEP;steps++;}}renderer.adapt(raw*1000,raw);renderer.render();}
requestAnimationFrame(frame);

import * as THREE from '../vendor/three.module.js';
import {CONFIG} from './config.js';
import {Track,roadX,roadY} from './track.js';
import {createCar,animateCar} from './vehicles.js';
import {Traffic} from './traffic.js';
import {Physics} from './physics.js';
import {ChaseCamera} from './camera.js';
import {Effects} from './effects.js';
import {AudioEngine} from './audio.js';
export class Game{
 constructor(renderer,hud,input){this.r=renderer;this.hud=hud;this.input=input;this.scene=renderer.scene;this.camera=renderer.camera;this.track=new Track(this.scene);this.player=createCar(CONFIG.COLORS.PLAYER,0);this.scene.add(this.player);this.traffic=new Traffic(this.scene);this.physics=new Physics();this.chase=new ChaseCamera(this.camera);this.effects=new Effects(this.scene);this.audio=new AudioEngine();this.mode='start';this.distance=0;this.score=0;this.time=CONFIG.GAME.START_TIME;this.nextMarker=1;this.best=0;this.lastControls={};this.onCollision=()=>this.collision();this.hudState={time:0,score:0,speed:0,distance:0,nextMarker:1,markerInterval:CONFIG.GAME.MARKER_INTERVAL,unitsPerMile:CONFIG.GAME.GAME_UNITS_PER_MILE};try{this.best=Number(localStorage.getItem('neon-run-best')||0);if(!Number.isFinite(this.best))this.best=0;}catch{this.best=0;}this.track.setNextMarker(1);this.track.update(0);this.updateHud();}
 async start(){await this.audio.start();this.audio.ui();this.reset();this.mode='running';this.hud.hideScreens();}
 reset(){this.physics.reset();this.distance=0;this.score=0;this.time=CONFIG.GAME.START_TIME;this.nextMarker=1;this.track.setNextMarker(1);this.track.update(0);this.traffic.reset(0);this.effects.reset();this.player.position.set(roadX(0),roadY(0),0);this.player.rotation.set(0,0,0);this.chase.update(1/60,0,0,0,0);this.updateHud();}
 pause(){if(this.mode!=='running')return;this.mode='paused';this.input.clear();this.hud.showPaused();}
 resume(){if(this.mode!=='paused')return;this.mode='running';this.hud.hidePaused();}
 collision(){if(this.physics.collide())this.audio.crash();}
 update(dt){if(this.mode!=='running')return;const controls=this.input.update();const result=this.physics.update(dt,controls);const previous=this.distance;this.distance+=this.physics.speed*dt;const miles=(this.distance-previous)/CONFIG.GAME.GAME_UNITS_PER_MILE;this.score+=miles*CONFIG.SCORING.POINTS_PER_MILE*(1+CONFIG.SCORING.SPEED_WEIGHT*result.ratio);this.time=Math.max(0,this.time-dt);
 const gateZ=this.nextMarker*CONFIG.GAME.MARKER_INTERVAL*CONFIG.GAME.GAME_UNITS_PER_MILE;if(previous<gateZ&&this.distance>=gateZ){if(Math.abs(this.physics.lateral)<CONFIG.ROAD.HALF_WIDTH-1){this.time+=CONFIG.GAME.MARKER_BONUS;this.hud.showPopup('+'+CONFIG.GAME.MARKER_BONUS+' SEC');this.audio.marker();}else this.hud.showPopup('GATE MISSED');this.nextMarker++;this.track.setNextMarker(this.nextMarker);}
 this.traffic.update(dt,this.distance,this.physics.lateral,this.onCollision);
 if(result.offroad&&Math.random()<.65)this.effects.emit(this.player.position.x,this.player.position.y+.5,this.distance-2);
 this.effects.update(dt);this.player.position.set(roadX(this.distance)+this.physics.lateral,roadY(this.distance)+.12,this.distance);this.player.rotation.y=(roadX(this.distance+2)-roadX(this.distance-2))/4+this.physics.steer*.07+this.physics.spin*.08;animateCar(this.player,this.physics.speed,this.physics.steer,dt);this.track.update(this.distance);this.chase.update(dt,this.distance,this.physics.lateral,this.physics.steer,this.physics.speed);this.audio.engine(this.physics.speed);this.updateHud();if(this.time<=0)this.end();}
 updateHud(){const h=this.hudState;h.time=this.time;h.score=this.score;h.speed=this.physics.speed;h.distance=this.distance;h.nextMarker=this.nextMarker;this.hud.update(h);}
 end(){if(this.mode!=='running')return;this.mode='over';this.input.clear();const miles=this.distance/CONFIG.GAME.GAME_UNITS_PER_MILE;this.best=Math.max(this.best,Math.floor(this.score));try{localStorage.setItem('neon-run-best',String(this.best));}catch{}this.hud.showGameOver(this.score,miles,this.best);}
}
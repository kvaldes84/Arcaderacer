export class HUD{
 constructor(){const $=id=>document.getElementById(id);this.timer=$('timer');this.score=$('score');this.speed=$('speed');this.distance=$('distance');this.progress=$('progress');this.next=$('next-mile');this.popup=$('popup');this.start=$('start');this.paused=$('paused');this.over=$('over');this.finalScore=$('final-score');this.finalDistance=$('final-distance');this.bestScore=$('best-score');}
 update({time,score,speed,distance,nextMarker,markerInterval,unitsPerMile}){const miles=distance/unitsPerMile;this.timer.textContent=Math.max(0,time).toFixed(1);this.timer.classList.toggle('critical',time<10);this.score.textContent=Math.floor(score).toString().padStart(6,'0');this.speed.textContent=Math.round(speed*3600/unitsPerMile);this.distance.textContent=miles.toFixed(2);const p=Math.max(0,Math.min(1,(miles-(nextMarker-1)*markerInterval)/markerInterval));this.progress.style.width=(p*100)+'%';this.next.textContent=Math.max(0,nextMarker*markerInterval-miles).toFixed(2)+' MI';}
 showPopup(text){this.popup.textContent=text;this.popup.classList.remove('show');void this.popup.offsetWidth;this.popup.classList.add('show');}
 showStart(){this.start.classList.remove('hidden');this.paused.classList.add('hidden');this.over.classList.add('hidden');}
 showPaused(){this.paused.classList.remove('hidden');}
 hidePaused(){this.paused.classList.add('hidden');}
 showGameOver(score,distance,best){this.finalScore.textContent=Math.floor(score).toLocaleString();this.finalDistance.textContent=distance.toFixed(2)+' MI';this.bestScore.textContent=best.toLocaleString();this.over.classList.remove('hidden');}
 hideScreens(){this.start.classList.add('hidden');this.paused.classList.add('hidden');this.over.classList.add('hidden');}
}
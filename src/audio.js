export class AudioEngine{
 constructor(){this.context=null;this.master=null;this.osc=null;this.gain=null;this.muted=false;}
 async start(){if(this.context){if(this.context.state==='suspended')await this.context.resume();return;}const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;this.context=new AC();this.master=this.context.createGain();this.master.gain.value=this.muted?0:.24;this.master.connect(this.context.destination);this.osc=this.context.createOscillator();this.osc.type='sawtooth';this.gain=this.context.createGain();this.gain.gain.value=.001;const filter=this.context.createBiquadFilter();filter.type='lowpass';filter.frequency.value=650;this.osc.connect(filter);filter.connect(this.gain);this.gain.connect(this.master);this.osc.start();}
 engine(speed){if(!this.context)return;const now=this.context.currentTime;this.osc.frequency.setTargetAtTime(55+speed*2.2,now,.08);this.gain.gain.setTargetAtTime(.012+speed/76*.045,now,.1);}
 tone(freq,duration,type='sine',volume=.25){if(!this.context)return;const now=this.context.currentTime,o=this.context.createOscillator(),g=this.context.createGain();o.type=type;o.frequency.setValueAtTime(freq,now);g.gain.setValueAtTime(volume,now);g.gain.exponentialRampToValueAtTime(.001,now+duration);o.connect(g);g.connect(this.master);o.start(now);o.stop(now+duration);}
 marker(){this.tone(880,.15);setTimeout(()=>this.tone(1320,.22),90);}
 crash(){this.tone(75,.22,'sawtooth',.3);this.tone(48,.3,'triangle',.22);}
 ui(){this.tone(620,.08,'sine',.12);}
 setMuted(v){this.muted=v;if(this.master&&this.context)this.master.gain.setTargetAtTime(v?0:.24,this.context.currentTime,.04);}
}
const $=id=>document.getElementById(id), stage=$('stage'), g=$('fx').getContext('2d');
const calm=matchMedia('(prefers-reduced-motion: reduce)').matches, session=crypto.randomUUID();
let state='idle', ac, analyser, gain, micAn, rec, stream, source, turn=0, abort, boot=0, errUntil=0, level=0, angle=0, mix=0, last=0, starting=false, wantStop=false;

// Saved settings
for(const id of ['title','vol','model','wake']){const el=$(id),k='jarvis-'+id;
  try{const v=localStorage.getItem(k); if(v!==null) el.type==='checkbox'?el.checked=v==='true':el.value=v}catch{}
  el.addEventListener('change',()=>{try{localStorage.setItem(k,el.type==='checkbox'?el.checked:el.value)}catch{}; if(id==='vol'&&gain)gain.gain.value=el.value; if(id==='wake')wake()})}

const setState=(s,msg)=>{state=s; $('status').textContent=msg||{idle:'Ready. Tap the core or mic to talk',listening:'Listening',thinking:'Thinking',speaking:'Speaking'}[s]};
const fail=msg=>{errUntil=performance.now()+1500; setState('idle',msg)};
const say=(who,t)=>{$('log').append(`${who}: ${t}\n`); $('log').scrollTop=1e9};

// Overlay, drawn in photo pixel coordinates
const CX=668, CY=326;
function arc(r,a,len,w,alpha,c){g.beginPath();g.arc(CX,CY,r,a,a+len);g.lineWidth=w;g.strokeStyle=`rgba(${c},${alpha})`;g.stroke()}
function rms(an){const d=new Uint8Array(an.fftSize);an.getByteTimeDomainData(d);return {d,v:Math.sqrt(d.reduce((s,x)=>s+(x-128)**2,0)/d.length)/128}}
function draw(t){
  const dt=Math.min(t-last,50); last=t; g.clearRect(0,0,1344,756); g.globalCompositeOperation='lighter';
  const an=state==='listening'?micAn:state==='speaking'?analyser:null, a=an?rms(an):null;
  level+=((a?Math.min(a.v*5,1):0)-level)*.25; mix+=((state==='thinking'?1:0)-mix)*.08;
  if(!calm) angle+=dt*(.00008+.0011*mix);
  const err=t<errUntil, c=err?'255,120,40':'80,200,255';
  const pulse=calm?.5:(Math.sin(t/900)+1)/2, k=boot?Math.min((t-boot)/1500,1):0;
  if(boot){
    const glow=g.createRadialGradient(CX,CY,20,CX,CY,150+level*90);
    glow.addColorStop(0,`rgba(${c},${(.06+pulse*.07+level*.35+(err?.25:0))*k})`); glow.addColorStop(1,`rgba(${c},0)`);
    g.fillStyle=glow; g.fillRect(CX-260,CY-260,520,520);
    [[262,1,.5],[207,-1.4,.6],[108,2,.45]].forEach(([r,s,l],i)=>{for(let n=0;n<3;n++)arc(r,angle*s+n*2.09+i,l*k,2,.45*k,c)});
    if(k<1) arc(175,-1.57,k*6.283,4,1-k,c);
    if(mix>.05&&!calm) for(let i=0;i<28;i++){const q=Math.random()*6.283,r=215+Math.random()*30;g.fillStyle=`rgba(${c},${Math.random()*mix})`;g.fillRect(CX+Math.cos(q)*r,CY+Math.sin(q)*r,7,2)}
    if(a){g.beginPath();for(let i=0;i<120;i++){const v=(a.d[i*4]-128)/128;g.lineTo(602+i*1.1,374+v*55*Math.sin(Math.PI*i/119))}g.lineWidth=2;g.strokeStyle=`rgb(${c})`;g.stroke()}
    if(!calm){const y=(t/14)%756;g.fillStyle=`rgba(${c},.06)`;g.fillRect(0,y,1344,3)}
    if(err){g.beginPath();g.arc(1076,40,7,0,6.283);g.fillStyle='#ffa028';g.fill()}
  }
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);

function init(){
  if(ac){ac.resume();return}
  ac=new AudioContext(); analyser=ac.createAnalyser(); gain=ac.createGain(); gain.gain.value=$('vol').value;
  analyser.connect(gain).connect(ac.destination); boot=performance.now(); $('start').hidden=true; setState('idle');
}
function interrupt(){turn++; abort?.abort(); try{source?.stop()}catch{}; source=null}
async function post(url,body,signal){
  const r=await fetch(url,{method:'POST',signal,...(body instanceof FormData?{body}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  if(!r.ok) throw new Error((await r.json().catch(()=>({}))).detail||'The server returned an error.');
  return r;
}
async function ask(text){
  init(); interrupt(); const id=turn; abort=new AbortController(); const signal=abort.signal;
  say('You',text); setState('thinking'); let queue=Promise.resolve(), voiceError='';
  const speak=s=>{
    const audio=post('/api/tts',{text:s},signal).then(r=>r.arrayBuffer()).then(b=>ac.decodeAudioData(b)).catch(e=>{voiceError=e.message});
    queue=queue.then(async()=>{const buf=await audio; if(!buf||id!==turn)return;
      setState('speaking'); source=ac.createBufferSource(); source.buffer=buf; source.connect(analyser);
      await new Promise(done=>{source.onended=done; source.start()})});
  };
  try{
    const reader=(await post('/api/chat',{session,text,title:$('title').value,model:$('model').value},signal)).body.pipeThrough(new TextDecoderStream()).getReader();
    let buf='';
    for(;;){const {value,done}=await reader.read(); if(done||id!==turn)break; buf+=value; const lines=buf.split('\n'); buf=lines.pop();
      for(const line of lines.filter(Boolean)){const e=JSON.parse(line);
        if(e.type==='sentence'){say('Jarvis',e.text); speak(e.text)}
        if(e.type==='error') voiceError=e.text;
        if(e.type==='timer') setTimeout(()=>{say('Timer',e.label+' is done'); ask(`The timer "${e.label}" has just finished. Tell me.`)},e.seconds*1000);
        if(e.type==='confirm') confirmBox(e)}}
    await queue; if(id===turn) voiceError?fail(voiceError):setState('idle');
  }catch(e){if(id===turn) fail(e.message)}
}
function confirmBox(e){
  $('panel').hidden=false;
  for(const ok of [true,false]){const b=document.createElement('button'); b.className='ui'; b.textContent=ok?e.label:'Cancel';
    b.onclick=()=>{if(ok&&e.url) window.open(e.url,'_blank','noopener'); post('/api/confirm',{id:e.id,ok}).catch(x=>fail(x.message)); $('ask').replaceChildren()}; $('ask').append(b)}
}

// auto: stop on silence (click and wake word). Otherwise stop when space is released.
async function listen(auto){
  if(starting||state==='listening')return; init(); interrupt(); starting=true; wantStop=false;
  try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})}
  catch{starting=false; return fail('Microphone blocked. Allow it in your browser, or type instead.')}
  starting=false; if(wantStop){stream.getTracks().forEach(t=>t.stop()); return}
  micAn=ac.createAnalyser(); ac.createMediaStreamSource(stream).connect(micAn);
  const chunks=[]; rec=new MediaRecorder(stream); rec.ondataavailable=e=>chunks.push(e.data);
  const began=performance.now(); let heard=0;
  const watch=auto&&setInterval(()=>{const n=performance.now(); if(rms(micAn).v>.025)heard=n; if(heard?n-heard>800:n-began>6000)stopListening()},100);
  rec.onstop=async()=>{clearInterval(watch); stream.getTracks().forEach(t=>t.stop());
    if(performance.now()-began<350){setState('idle'); return wake()}
    setState('thinking'); const f=new FormData(), type=rec.mimeType; f.append('audio',new Blob(chunks,{type}),type.includes('mp4')?'a.mp4':'a.webm');
    const id=turn;
    try{const {text}=await (await post('/api/stt',f)).json(); if(id!==turn)return; text?await ask(text):setState('idle','I did not catch that')}catch(e){fail(e.message)}
    wake()};
  setState('listening'); rec.start();
}
function stopListening(){if(starting)wantStop=true; if(rec?.state==='recording')rec.stop()}

let wr;
function wake(){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!$('wake').checked){wr?.abort(); wr=null; return}
  if(!SR) return fail('Wake word needs Chrome or Edge.');
  if(wr||!ac)return; wr=new SR(); wr.continuous=true; let hit=false;
  wr.onresult=e=>{if(/jarvis/i.test(e.results[e.results.length-1][0].transcript)&&state!=='listening'){hit=true; wr.abort()}};
  wr.onerror=e=>{if(e.error==='not-allowed'){$('wake').checked=false; fail('Wake word was blocked by the browser.')}};
  wr.onend=()=>{wr=null; if(hit)listen(true); else setTimeout(wake,500)}; wr.start();
}

const toggleTalk=()=>state==='listening'?stopListening():listen(true);
const panel=(settings)=>{const p=$('panel'),s=$('settings'); if(settings){p.hidden=false;s.hidden=!s.hidden}else p.hidden=!p.hidden};
async function info(kind){try{const s=await (await fetch('/api/status')).json(); $('panel').hidden=false;
  say('System',kind==='notes'?(s.notes.join('; ')||'No notes yet'):(s.missing.length?'Missing in .env: '+s.missing.join(', '):'All keys set. '+Object.values(s.models).join(', ')))}catch{fail('Server is not responding.')}}
// Hotspots: [x, y, label, action] in photo pixels
[[87,180,'Stop',()=>{interrupt();stopListening();setState('idle')}],[75,245,'Show or hide transcript',()=>panel()],[69,311,'Talk',toggleTalk],
 [69,376,'Notes',()=>info('notes')],[73,440,'Wake word',()=>{$('wake').click();say('System','Wake word '+($('wake').checked?'on':'off'))}],
 [82,504,'System status',()=>info()],[95,568,'Settings',()=>panel(true)],[1234,39,'Settings',()=>panel(true)],
 [1300,39,'Full screen',()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()],
 [CX,CY,'Talk',toggleTalk]].forEach(([x,y,label,fn])=>{const b=document.createElement('button'); b.className='hot'; b.title=label; b.ariaLabel=label;
  b.style.left=x/13.44+'%'; b.style.top=y/7.56+'%'; if(x===CX){b.style.width='20%';b.style.height='35%';b.style.borderRadius='50%'}
  b.onclick=()=>{init();b.blur();fn()}; stage.append(b)});
$('start').onclick=()=>{init();wake();info()};
$('form').onsubmit=e=>{e.preventDefault(); const t=$('text').value.trim(); $('text').value=''; if(t)ask(t)};
const typing=e=>/INPUT|BUTTON/.test(e.target.tagName);
addEventListener('keydown',e=>{if(e.code==='Space'&&!typing(e)){e.preventDefault(); if(!e.repeat)listen(false)} if(e.key==='Escape'){interrupt();setState('idle')}});
addEventListener('keyup',e=>{if(e.code==='Space'&&!typing(e))stopListening()});

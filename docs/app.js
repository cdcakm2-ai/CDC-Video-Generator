'use strict';
/* CDC Video Generator — Web/PWA. Zip එක browser එක ඇතුළෙම කියවනවා, upload වෙන්නේ නැහැ.
   Render: template.html canvas එක frame-by-frame; WebCodecs තියෙනවා නම් MP4 (H.264+AAC),
   නැත්නම් MediaRecorder (Safari MP4 / වෙන browser WebM). */
const $=id=>document.getElementById(id);
const statusEl=$('status'),barWrap=$('barWrap'),barEl=$('bar');
let PKG=null; // {data, entries:Map name->{blob()}, name}
function setStatus(s,pct){statusEl.textContent=s;
  if(pct!=null){barWrap.style.display='block';barEl.style.width=Math.max(0,Math.min(100,pct))+'%';}}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

/* ---------------- zip reader (store + deflate) ---------------- */
async function readZip(file){
  const buf=new Uint8Array(await file.arrayBuffer());
  const dv=new DataView(buf.buffer);
  let eocd=-1;
  for(let i=buf.length-22;i>=Math.max(0,buf.length-66000);i--){
    if(dv.getUint32(i,true)===0x06054b50){eocd=i;break;}}
  if(eocd<0)throw new Error('zip ගොනුව කියවන්න බැරි වුණා');
  const count=dv.getUint16(eocd+10,true);
  let off=dv.getUint32(eocd+16,true);
  const entries=new Map();const dec=new TextDecoder();
  for(let n=0;n<count;n++){
    if(dv.getUint32(off,true)!==0x02014b50)break;
    const method=dv.getUint16(off+10,true);
    const csize=dv.getUint32(off+20,true);
    const nlen=dv.getUint16(off+28,true),elen=dv.getUint16(off+30,true),clen=dv.getUint16(off+32,true);
    const lho=dv.getUint32(off+42,true);
    const name=dec.decode(buf.subarray(off+46,off+46+nlen));
    entries.set(name,{method,csize,lho});
    off+=46+nlen+elen+clen;
  }
  async function entryBytes(name){
    const e=entries.get(name);if(!e)return null;
    const nlen=dv.getUint16(e.lho+26,true),elen=dv.getUint16(e.lho+28,true);
    const start=e.lho+30+nlen+elen;
    const comp=buf.subarray(start,start+e.csize);
    if(e.method===0)return comp.slice();
    if(e.method===8){
      if(typeof DecompressionStream==='undefined')
        throw new Error('මේ browser එක පරණ වැඩියි — Safari/Chrome අලුත් version එකක් පාවිච්චි කරන්න');
      const ds=new DecompressionStream('deflate-raw');
      const out=await new Response(new Blob([comp]).stream().pipeThrough(ds)).arrayBuffer();
      return new Uint8Array(out);
    }
    throw new Error('zip එකේ නොදන්නා compression එකක් තියෙනවා');
  }
  return {entries,entryBytes};
}
const MIME={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',
  wav:'audio/wav',mp3:'audio/mpeg',m4a:'audio/mp4',aac:'audio/aac',ogg:'audio/ogg'};
const mimeOf=p=>MIME[(p.split('.').pop()||'').toLowerCase()]||'application/octet-stream';

/* ---------------- UI: package + divisions ---------------- */
$('pick').onclick=()=>$('file').click();
const MONTHS_SI=['ජනවාරි','පෙබරවාරි','මාර්තු','අප්‍රේල්','මැයි','ජුනි','ජුලි','අගෝස්තු','සැප්තැම්බර්','ඔක්තෝබර්','නොවැම්බර්','දෙසැම්බර්'];
async function universalImport(files){
  // v1.3.1: PPTX/PDF/Word/images/audio -> synthetic package in memory.
  const entries=new Map(),store=new Map();let imgN=0,audioFile=null;const programmes=[];
  const clean=t=>String(t||'').replace(/\s+/g,' ').trim();
  const saveImg=bytes=>{const rel=`images/imp${imgN++}.jpg`;store.set(rel,bytes);entries.set(rel,{});return rel};
  const saveAud=bytes=>{if(audioFile)return;audioFile='audio/voice.mp3';store.set(audioFile,bytes);entries.set(audioFile,{})};
  const addProg=(lines,photos)=>{lines=lines.map(clean).filter(Boolean);
    if(lines.length||photos.length)programmes.push({titleSi:(lines[0]||'වැඩසටහන').slice(0,90),
      descriptionSi:(lines.slice(1).join(' ')||lines[0]||'').slice(0,420),photos})};
  const xmlTexts=(xml,tag)=>[...xml.matchAll(new RegExp('<'+tag+'[^>]*>([^<]*)</'+tag+'>','g'))].map(m=>clean(m[1])).filter(Boolean);
  let title='';
  for(const f of files){
    const e=(f.name.split('.').pop()||'').toLowerCase(),base=f.name.replace(/\.[^.]+$/,'');
    if(!title)title=base;
    if(['jpg','jpeg','png','webp','gif'].includes(e)){addProg([base],[saveImg(new Uint8Array(await f.arrayBuffer()))]);continue}
    if(['mp3','wav','m4a','aac','ogg'].includes(e)){saveAud(new Uint8Array(await f.arrayBuffer()));continue}
    if(e==='pptx'||e==='docx'){
      const zip=await readZip(f),media=new Map();
      for(const name of zip.entries.keys()){const me=(name.split('.').pop()||'').toLowerCase();
        if(['jpg','jpeg','png','webp','gif'].includes(me))media.set(name,saveImg(await zip.entryBytes(name)));
        else if(['mp3','wav','m4a','aac','ogg'].includes(me))saveAud(await zip.entryBytes(name));}
      if(e==='pptx'){
        const slides=[...zip.entries.keys()].filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n))
          .sort((x,y)=>x.localeCompare(y,undefined,{numeric:true}));
        for(const sl of slides){const photos=[];
          const relName='ppt/slides/_rels/'+sl.split('/').pop()+'.rels';
          if(zip.entries.has(relName)){const rel=new TextDecoder().decode(await zip.entryBytes(relName));
            for(const m of rel.matchAll(/Target="([^"]+)"/g)){const t='ppt/'+m[1].replace(/^\.\.\//,'');
              if(media.has(t))photos.push(media.get(t));}}
          addProg(xmlTexts(new TextDecoder().decode(await zip.entryBytes(sl)),'a:t'),photos);}
        if(!programmes.length&&media.size)addProg([base],[...media.values()]);
      }else{
        const lines=zip.entries.has('word/document.xml')
          ?xmlTexts(new TextDecoder().decode(await zip.entryBytes('word/document.xml')),'w:t'):[];
        const photos=[...media.values()],chunks=[];
        for(let i=0;i<lines.length;i+=4)chunks.push(lines.slice(i,i+4));
        if(!chunks.length)chunks.push([base]);
        chunks.forEach((c,i)=>addProg(c,photos.filter((_,k)=>k%chunks.length===i)));
      }
      continue;
    }
    if(e==='pdf'){
      const buf=new Uint8Array(await f.arrayBuffer());let raw='';for(let i=0;i<buf.length;i+=8192)raw+=String.fromCharCode(...buf.subarray(i,i+8192));
      const photos=[],lines=[];
      for(const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)){
        const st=m[1];
        if(st.charCodeAt(0)===0xFF&&st.charCodeAt(1)===0xD8){
          const b=new Uint8Array(st.length);for(let i=0;i<st.length;i++)b[i]=st.charCodeAt(i)&255;photos.push(saveImg(b));}
        else if(typeof DecompressionStream!=='undefined'){try{
          const b=new Uint8Array(st.length);for(let i=0;i<st.length;i++)b[i]=st.charCodeAt(i)&255;
          const dec=new TextDecoder('latin1').decode(await new Response(
            new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
          for(const t of dec.matchAll(/\(([^)]{2,})\)\s*Tj/g))lines.push(clean(t[1]));
        }catch(_){}}
      }
      const tl=lines.filter(l=>l.length>2);
      if(tl.length){const chunks=[];for(let i=0;i<tl.length;i+=4)chunks.push(tl.slice(i,i+4));
        chunks.forEach((c,i)=>addProg(c,photos.filter((_,k)=>k%chunks.length===i)));}
      else if(photos.length)photos.forEach((p,i)=>addProg([base+' '+(i+1)],[p]));
      else addProg([base],[]);
      continue;
    }
    if(e==='txt'){const lines=(await f.text()).split(/\n+/).map(clean).filter(Boolean);
      for(let i=0;i<lines.length;i+=4)addProg(lines.slice(i,i+4),[]);continue}
    throw new Error('සහාය නොදක්වන ගොනුව: '+f.name);
  }
  if(!programmes.length)throw new Error('ගොනු වලින් විස්තර හමු නොවීය');
  const now=new Date(),y=now.getFullYear(),mo=now.getMonth()+1,n=Math.min(30,programmes.length);
  const progs=programmes.slice(0,30).map((p,i)=>({id:'imp-'+i,
    date:`${y}-${String(mo).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`,
    dateSi:`${y} ${MONTHS_SI[mo-1]} ${String(now.getDate()).padStart(2,'0')}`,
    titleSi:p.titleSi,descriptionSi:p.descriptionSi,sectorSi:'ප්‍රජා දැනුවත් කිරීම්',photos:p.photos}));
  const name=clean(title).slice(0,40)||'ආනයනය කළ වැඩසටහන්';
  const data={schemaVersion:1,packageType:'cdc-video-data',
    month:{year:y,month:mo,monthNameSi:MONTHS_SI[mo-1],ym:`${y}-${String(mo).padStart(2,'0')}`},
    divisions:[{code:'import',codeSi:'',nameSi:name,audio:audioFile?{file:audioFile}:null,programmes:progs,
      sidebar:{monthCount:n,totalCount:n,monthSectors:1,monthSectorsTotal:10,diversity:1,diversityTotal:10,
        diversityPct:10,sectors:[{nameSi:'දැනුවත්',count:n}]}}],
    progress:{monthly:{programmes:n,divisions:1,activeDays:1,sectors:[{nameSi:'ප්‍රජා දැනුවත් කිරීම්',count:n,color:'#0284C7'}],
        topDivision:{labelSi:name,count:n},weekday:[0,0,0,0,0,0,n]},
      cumulative:{total:n,divisions:1,divisionsTotal:63,activeDays:1,
        months:[{labelSi:MONTHS_SI[mo-1].slice(0,4),yearShort:String(y).slice(2),count:n}],
        peakMonth:{labelSi:MONTHS_SI[mo-1]+' '+y,count:n},
        sectors:[{nameSi:'ප්‍රජා දැනුවත් කිරීම්',count:n,color:'#0284C7'}]},
      detail:{top10:[{rank:1,labelSi:name,count:n}],diversityTop:[{labelSi:name,sectors:1,programmes:n}],
        weekday:[0,0,0,0,0,0,n],weekdayPct:0,weekendPct:100}},ticker:{}};
  return {data,zip:{entries,entryBytes:async name=>store.get(name)||null},prefix:'',name:files[0].name};
}
$('file').onchange=async()=>{
  const files=[...$('file').files];if(!files.length)return;
  try{
    setStatus('ගොනු කියවමින්…');
    if(files.length===1&&/\.zip$/i.test(files[0].name)){
      const f=files[0],zip=await readZip(f);
      let dataName=[...zip.entries.keys()].find(n=>/(^|\/)data\.json$/.test(n));
      if(!dataName)throw new Error('මේ zip එකේ data.json එක නැහැ');
      const prefix=dataName.slice(0,dataName.length-'data.json'.length);
      const data=JSON.parse(new TextDecoder().decode(await zip.entryBytes(dataName)));
      if(data.packageType!=='cdc-video-data'||data.schemaVersion!==1)throw new Error('නොදන්නා දත්ත version එකකි');
      PKG={data,zip,prefix,name:f.name};
    }else PKG=await universalImport(files);
    const data=PKG.data,m=data.month||{};
    renderEditFields();
    $('pkgInfo').textContent=`${PKG.name} — ${m.year||''} ${m.monthNameSi||''}, වසම් ${(data.divisions||[]).length}ක්`;
    const box=$('divs');box.innerHTML='';
    (data.divisions||[]).forEach(d=>{
      const lab=document.createElement('label');lab.className='div';
      const cb=document.createElement('input');cb.type='checkbox';cb.checked=true;cb.value=d.code;
      const sp=document.createElement('span');
      sp.textContent=`${d.nameSi} — වැඩසටහන් ${(d.programmes||[]).length}${d.audio?'':' (හඬ නැහැ)'}`;
      lab.append(cb,sp);box.appendChild(lab);
    });
    $('gen').disabled=false;
    setStatus('හරි, දැන් වසම් තෝරලා Video එක හදන්න ඔබන්න.');
  }catch(e){setStatus('දෝෂය: '+(e.message||e));}
};
$('selAll').onclick=()=>document.querySelectorAll('#divs input').forEach(c=>c.checked=true);
$('selNone').onclick=()=>document.querySelectorAll('#divs input').forEach(c=>c.checked=false);

/* Video parts (v1.5.6): opening / wasam name+programmes / progress
   slides — any one, any two, or all three. Choice is remembered. */
const PART_IDS=['opening','wasam','progress'];
function selectedParts(){return{opening:$('opening').checked,wasam:$('wasam').checked,progress:$('progress').checked};}
function anyPartSelected(){const p=selectedParts();return p.opening||p.wasam||p.progress;}
function partsSuffix(){const p=selectedParts();
  if(p.opening&&p.wasam&&p.progress)return'';
  if(p.opening&&p.wasam)return'-progress-නැති';
  if(p.wasam&&p.progress)return'-opening-නැති';
  if(p.opening&&p.progress)return'-වසම-නැති';
  if(p.opening)return'-opening-විතරක්';
  if(p.wasam)return'-වසම-විතරක්';
  if(p.progress)return'-progress-විතරක්';
  return'-කොටස්-නැති';}
try{
  const savedParts=JSON.parse(localStorage.getItem('cdc-video-parts')||'null');
  if(savedParts)PART_IDS.forEach(id=>{if(savedParts[id]===false)$(id).checked=false;});
}catch(e){}
PART_IDS.forEach(id=>$(id).addEventListener('change',()=>{
  try{localStorage.setItem('cdc-video-parts',JSON.stringify(selectedParts()));}catch(e){}
}));

/* ---------------- audio mix (OfflineAudioContext) ---------------- */
function b64ToBuf(dataUrl){
  const b64=dataUrl.split(',')[1],bin=atob(b64),u=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
  return u.buffer;
}
async function mixAudio(timing,totalSec){
  const SR=48000,ctx=new OfflineAudioContext(2,Math.ceil(totalSec*SR),SR);
  const decode=async buf=>ctx.decodeAudioData(buf.slice(0));
  const voiceIv=[],fxIv=[];
  const addBuf=(buf,at,gain,offset=0,dur=null)=>{
    if(at>=totalSec)return;
    // at may be negative (progress-only first explosion): skip that
    // head of the file so the peak stays aligned to the slide change.
    if(at<0){offset+=-at;if(dur!=null)dur+=at;at=0;if(offset>=buf.duration||(dur!=null&&dur<=0))return;}
    const src=ctx.createBufferSource();src.buffer=buf;
    const g=ctx.createGain();g.gain.value=gain;
    src.connect(g).connect(ctx.destination);
    if(dur!=null)src.start(at,offset,dur);else src.start(at,offset);
  };
  const voiceCache=new Map();
  const wasamOn=!timing.parts||timing.parts.wasam!==false;
  for(const sec of (wasamOn?timing.sections:[])){
    const div=PKG.data.divisions.find(d=>d.code===sec.code);
    if(!div||!div.audio||!div.audio.file||!sec.voiceSegs)continue;
    if(!voiceCache.has(div.audio.file)){
      const bytes=await PKG.zip.entryBytes(PKG.prefix+div.audio.file);
      voiceCache.set(div.audio.file,bytes?await decode(bytes.buffer):null);
    }
    const buf=voiceCache.get(div.audio.file);if(!buf)continue;
    // v1.5.3: ONE continuous voice per wasam, never cut per programme.
    const vc=sec.voiceContinuous||(sec.voiceSegs.length?{
      startSec:sec.voiceSegs[0].startSec,
      endSec:sec.voiceSegs[sec.voiceSegs.length-1].endSec,
      offsetSec:sec.voiceOffsets[0]}:null);
    if(vc){const dur=vc.endSec-vc.startSec; // continuous, exactly as recorded
      addBuf(buf,vc.offsetSec,1.0,vc.startSec,dur);
      voiceIv.push([vc.offsetSec,vc.offsetSec+dur]);}
  }
  const A=window.__ASSETS__;
  const dragon=await decode(b64ToBuf(A['audio/dramatic-intro.mp3']));
  const piano=await decode(b64ToBuf(A['audio/piano-hit.mp3']));
  (wasamOn?timing.sections:[]).forEach(sec=>{addBuf(dragon,sec.introStart+1.1,.35);fxIv.push([sec.introStart+1.1,sec.introStart+1.1+dragon.duration]);});
  (wasamOn?timing.sections.slice(1):[]).forEach(sec=>{addBuf(piano,sec.introStart-.25,.35);fxIv.push([sec.introStart-.25,sec.introStart-.25+piano.duration]);});
  (wasamOn?timing.sections:[]).forEach(sec=>sec.programmeStarts.slice(1).forEach(st=>{
    addBuf(piano,st-.25,.35);fxIv.push([st-.25,st-.25+piano.duration]);}));
  if(timing.includeProgress){
    const boom=await decode(b64ToBuf(A['audio/transition-explosion.mp3']));
    const ps=timing.progress.start,SL=timing.SLIDE;
    [ps-.6,ps+SL-.8,ps+2*SL-.8].forEach(t=>{addBuf(boom,t,.35);fxIv.push([t,t+boom.duration]);});
  }
  // music: loop, duck under voice/effects (0.035), quiet 0.11, fade in/out
  const music=await decode(b64ToBuf(A['audio/cdc-bg-music-low.mp3']));
  const msrc=ctx.createBufferSource();msrc.buffer=music;msrc.loop=true;
  const duck=ctx.createGain(),fade=ctx.createGain();
  const iv=[...voiceIv,...fxIv].sort((a,b)=>a[0]-b[0]);
  duck.gain.setValueAtTime(.11,0);
  let cur=.11;
  const events=[];
  iv.forEach(([a,b])=>{events.push([Math.max(0,a-.4),.035]);events.push([Math.min(totalSec,b+.4),.11]);});
  events.sort((a,b)=>a[0]-b[0]);
  // collapse: under if any interval covers the point
  const under=t=>iv.some(([a,b])=>t>=a-.4&&t<=b+.4);
  for(let t=0;t<=totalSec;t+=.5){
    const v=under(t)?.035:.11;
    if(v!==cur){duck.gain.linearRampToValueAtTime(v,Math.max(0,t));cur=v;}
  }
  fade.gain.setValueAtTime(0,0);
  fade.gain.linearRampToValueAtTime(1,Math.min(2.85,totalSec/4));
  fade.gain.setValueAtTime(1,Math.max(0,totalSec-5));
  fade.gain.linearRampToValueAtTime(0,totalSec);
  msrc.connect(duck).connect(fade).connect(ctx.destination);
  msrc.start(0.05);
  return ctx.startRendering();
}

/* ---------------- minimal MP4 muxer (H.264 + AAC) ---------------- */
function muxMp4(vSamples,aSamples,vDesc,aDesc,W,H,fps,totalSec){
  const enc=new TextEncoder();
  const u32=n=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n>>>0);return b;};
  const u16=n=>{const b=new Uint8Array(2);new DataView(b.buffer).setUint16(0,n);return b;};
  const cat=arrs=>{let n=0;arrs.forEach(a=>n+=a.length);const o=new Uint8Array(n);let p=0;
    arrs.forEach(a=>{o.set(a,p);p+=a.length;});return o;};
  const box=(type,...parts)=>{const body=cat(parts);return cat([u32(body.length+8),enc.encode(type),body]);};
  const full=(type,ver,flags,...parts)=>box(type,new Uint8Array([ver,flags>>16&255,flags>>8&255,flags&255]),...parts);
  const zeros=n=>new Uint8Array(n);
  const matrix=cat([u32(0x10000),u32(0),u32(0),u32(0),u32(0x10000),u32(0),u32(0),u32(0),u32(0x40000000)]);
  const now=Math.floor(Date.now()/1000)+2082844800;
  function trak(isVideo,chunkOffset){
    const samples=isVideo?vSamples:aSamples;
    const timescale=isVideo?fps*1000:48000;
    const durUnits=isVideo?samples.length*1000
      :Math.round(totalSec*48000);
    const tkhd=full('tkhd',0,7,u32(0),u32(now),u32(now),u32(isVideo?1:2),u32(0),
      u32(Math.round(totalSec*1000)),zeros(8),u16(0),u16(0),u16(isVideo?0:0x100),u16(0),
      matrix,u32(isVideo?W<<16:0),u32(isVideo?H<<16:0));
    const mdhd=full('mdhd',0,0,u32(now),u32(now),u32(timescale),u32(durUnits),u16(0x55c4),u16(0));
    const hdlr=full('hdlr',0,0,u32(0),enc.encode(isVideo?'vide':'soun'),zeros(12),
      enc.encode(isVideo?'VideoHandler\0':'SoundHandler\0'));
    const dinf=box('dinf',box('dref',new Uint8Array([0,0,0,0]),u32(1),
      full('url ',0,1)));
    let stsd;
    if(isVideo){
      const avc1=box('avc1',zeros(6),u16(1),zeros(16),u16(W),u16(H),
        u32(0x480000),u32(0x480000),u32(0),u16(1),zeros(32),u16(0x18),u16(0xffff),
        box('avcC',vDesc));
      stsd=full('stsd',0,0,u32(1),avc1);
    }else{
      const asc=aDesc&&aDesc.length?aDesc:new Uint8Array([0x12,0x10]);
      const esds=full('esds',0,0,new Uint8Array([
        0x03,0x19,0x00,0x02,0x00,
        0x04,0x11,0x40,0x15,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,
        0x05,asc.length,...asc,
        0x06,0x01,0x02]));
      const mp4a=box('mp4a',zeros(6),u16(1),zeros(8),u16(2),u16(16),u16(0),u16(0),
        u32(48000<<16),esds);
      stsd=full('stsd',0,0,u32(1),mp4a);
    }
    // stts: run-length of sample durations
    const durs=samples.map((s,i)=>{
      if(isVideo)return 1000;
      const next=samples[i+1];
      return next?Math.max(1,Math.round((next.ts-s.ts)*48)):1024;});
    const runs=[];durs.forEach(d=>{const r=runs[runs.length-1];
      if(r&&r[1]===d)r[0]++;else runs.push([1,d]);});
    const stts=full('stts',0,0,u32(runs.length),...runs.flatMap(r=>[u32(r[0]),u32(r[1])]));
    const stss=isVideo?full('stss',0,0,
      u32(samples.filter(s=>s.key).length),
      ...samples.map((s,i)=>s.key?u32(i+1):null).filter(Boolean)):new Uint8Array(0);
    const stsc=full('stsc',0,0,u32(1),u32(1),u32(samples.length),u32(1));
    const stsz=full('stsz',0,0,u32(0),u32(samples.length),...samples.map(s=>u32(s.data.length)));
    const stco=full('stco',0,0,u32(1),u32(chunkOffset));
    const stbl=box('stbl',stsd,stts,stss,stsc,stsz,stco);
    const minf=box('minf',isVideo?full('vmhd',0,1,u16(0),u16(0),u16(0),u16(0))
      :full('smhd',0,0,u16(0),u16(0)),dinf,stbl);
    return box('trak',tkhd,box('mdia',mdhd,hdlr,minf));
  }
  const ftyp=box('ftyp',enc.encode('isom'),u32(0x200),
    enc.encode('isom'),enc.encode('iso2'),enc.encode('avc1'),enc.encode('mp41'));
  const vBytes=vSamples.reduce((a,s)=>a+s.data.length,0);
  const aBytes=aSamples.reduce((a,s)=>a+s.data.length,0);
  const mvhd=full('mvhd',0,0,u32(now),u32(now),u32(1000),u32(Math.round(totalSec*1000)),
    u32(0x10000),u16(0x100),u16(0),zeros(8),matrix,zeros(24),u32(3));
  // moov size is offset-independent (stco fixed width): build twice
  let moov=box('moov',mvhd,trak(true,0),trak(false,0));
  const mdatHeader=8;
  const vOff=ftyp.length+moov.length+mdatHeader;
  moov=box('moov',mvhd,trak(true,vOff),trak(false,vOff+vBytes));
  const mdat=cat([u32(vBytes+aBytes+mdatHeader),enc.encode('mdat'),
    ...vSamples.map(s=>s.data),...aSamples.map(s=>s.data)]);
  return new Blob([ftyp,moov,mdat],{type:'video/mp4'});
}

/* ---------------- encoders ---------------- */
async function encodeWebCodecs(canvas,renderFrame,totalSec,fps,W,H,audioBuf,onProg){
  const vSamples=[],aSamples=[];let vDesc=null,aDesc=null,encErr=null;
  const vEnc=new VideoEncoder({
    output:(chunk,meta)=>{const d=new Uint8Array(chunk.byteLength);chunk.copyTo(d);
      vSamples.push({data:d,key:chunk.type==='key',ts:chunk.timestamp/1000});
      if(meta&&meta.decoderConfig&&meta.decoderConfig.description)
        vDesc=new Uint8Array(meta.decoderConfig.description);},
    error:e=>{encErr=e;}});
  const codecs=H>=1080?['avc1.640028','avc1.64002a','avc1.42002a']:['avc1.64001f','avc1.42001f'];
  let configured=false;
  for(const codec of codecs){
    const cfg={codec,width:W,height:H,bitrate:H>=1080?12000000:8000000,
      framerate:fps,latencyMode:'quality',avc:{format:'avc'}};
    try{const s=await VideoEncoder.isConfigSupported(cfg);
      if(s.supported){vEnc.configure(cfg);configured=true;break;}}catch(e){}
  }
  if(!configured)throw new Error('WebCodecs H.264 නැහැ');
  const frames=Math.ceil(totalSec*fps);
  for(let i=0;i<frames;i++){
    if(cancelRequested)throw new Error('අවලංගු කළා.');
    if(encErr)throw encErr;
    renderFrame(i/fps);
    const vf=new VideoFrame(canvas,{timestamp:Math.round(i*1e6/fps),
      duration:Math.round(1e6/fps)});
    vEnc.encode(vf,{keyFrame:i%48===0});vf.close();
    while(vEnc.encodeQueueSize>8)await sleep(10);
    if(i%12===0){onProg(i/frames*.8);await sleep(0);}
  }
  await vEnc.flush();vEnc.close();
  // audio AAC
  const aEnc=new AudioEncoder({
    output:(chunk,meta)=>{const d=new Uint8Array(chunk.byteLength);chunk.copyTo(d);
      aSamples.push({data:d,ts:chunk.timestamp/1000});
      if(meta&&meta.decoderConfig&&meta.decoderConfig.description)
        aDesc=new Uint8Array(meta.decoderConfig.description);},
    error:e=>{encErr=e;}});
  const aCfg={codec:'mp4a.40.2',sampleRate:48000,numberOfChannels:2,bitrate:160000};
  const aSup=await AudioEncoder.isConfigSupported(aCfg).catch(()=>null);
  if(!aSup||!aSup.supported)throw new Error('AAC encoder නැහැ');
  aEnc.configure(aCfg);
  const L=audioBuf.getChannelData(0),R=audioBuf.getChannelData(1);
  for(let off=0;off<L.length;off+=1024){
    const n=Math.min(1024,L.length-off);
    const data=new Float32Array(n*2);
    data.set(L.subarray(off,off+n),0);data.set(R.subarray(off,off+n),n);
    const ad=new AudioData({format:'f32-planar',sampleRate:48000,
      numberOfFrames:n,numberOfChannels:2,timestamp:Math.round(off/48),data});
    if(encErr)throw encErr;
    aEnc.encode(ad);ad.close();
    while(aEnc.encodeQueueSize>16)await sleep(5);
  }
  await aEnc.flush();aEnc.close();
  if(encErr)throw encErr;
  if(!vDesc)throw new Error('H.264 විස්තර ලැබුණේ නැහැ');
  onProg(.95);
  return muxMp4(vSamples,aSamples,vDesc,aDesc,W,H,fps,totalSec);
}
async function encodeMediaRecorder(canvas,renderFrame,totalSec,fps,audioBuf,onProg){
  const mimes=['video/mp4;codecs="avc1.640028,mp4a.40.2"','video/mp4',
    'video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'];
  const mime=mimes.find(m=>window.MediaRecorder&&MediaRecorder.isTypeSupported(m));
  if(!mime)throw new Error('මේ browser එකේ video හදන්න බැහැ — Safari/Chrome අලුත් version එකක් පාවිච්චි කරන්න');
  const actx=new (window.AudioContext||window.webkitAudioContext)({sampleRate:48000});
  const dest=actx.createMediaStreamDestination();
  const src=actx.createBufferSource();src.buffer=audioBuf;src.connect(dest);
  const stream=new MediaStream([...canvas.captureStream(fps).getVideoTracks(),
    ...dest.stream.getAudioTracks()]);
  const rec=new MediaRecorder(stream,{mimeType:mime,
    videoBitsPerSecond:canvas.height>=1080?12000000:8000000,audioBitsPerSecond:160000});
  const chunks=[];rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
  const done=new Promise(r=>rec.onstop=r);
  await actx.resume();
  rec.start(500);src.start();
  const t0=performance.now();
  await new Promise(resolve=>{
    const tick=()=>{
      if(cancelRequested){resolve();return;}
      const t=(performance.now()-t0)/1000;
      if(t>=totalSec){renderFrame(totalSec-.01);resolve();return;}
      renderFrame(t);onProg(t/totalSec*.95);
      requestAnimationFrame(tick);
    };tick();
  });
  await sleep(300);rec.stop();await done;actx.close();
  return new Blob(chunks,{type:mime.split(';')[0]});
}

/* ---------------- voice timing (v1.5.4, hardened v1.5.5) ----------------
   Copied from renderer/audio-timing.mjs, exports dropped. The script is
   one connected narration (එදිනම connectors); dashboard programmeTimings
   are a character-weight estimate snapped to a pause valley, NOT exact,
   so they are only a prior. Boundaries align to the real sentence-end
   pause in the waveform; switch just before the connector starts.
   v1.5.5: a real waveform pause always beats the supplied estimate;
   the source is reported, never silent. */
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const r3=v=>Math.round(v*1000)/1000;
/** RMS energy per 20ms window + an adaptive speech/silence threshold. */
function energyProfile(samples, sampleRate) {
  const win = Math.max(1, Math.round(sampleRate * 0.02));
  const n = Math.floor(samples.length / win);
  const rms = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < win; k++) { const v = samples[i * win + k]; s += v * v; }
    rms[i] = Math.sqrt(s / win);
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const pct = p => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0;
  const noise = pct(0.2), speech = pct(0.9);
  // Between the noise floor and speech level; never above 12% of speech.
  const threshold = Math.min(noise + (speech - noise) * 0.18, speech * 0.12 + 1e-6);
  return {rms, winSec: win / sampleRate, threshold, speech};
}

/** Silent runs (pauses) of at least minSec, as {start,end,mid} seconds. */
function findPauses(samples, sampleRate, minSec = 0.18) {
  const {rms, winSec, threshold} = energyProfile(samples, sampleRate);
  const pauses = [];
  let start = -1;
  for (let i = 0; i <= rms.length; i++) {
    const silent = i < rms.length && rms[i] <= threshold;
    if (silent && start < 0) start = i;
    if (!silent && start >= 0) {
      const a = start * winSec, b = i * winSec;
      if (b - a >= minSec) pauses.push({start: a, end: b, mid: (a + b) / 2});
      start = -1;
    }
  }
  return pauses;
}

/** First/last speech instant (leading/trailing silence trimmed). */
function speechSpan(samples, sampleRate) {
  const {rms, winSec, threshold} = energyProfile(samples, sampleRate);
  let first = -1, last = -1;
  for (let i = 0; i < rms.length; i++)
    if (rms[i] > threshold) { if (first < 0) first = i; last = i; }
  if (first < 0) return null;
  return {start: first * winSec, end: (last + 1) * winSec};
}

/**
 * Programme voice segments aligned to real sentence-end pauses.
 * samples: mono Float32Array. count: programme count.
 * opts.weights: relative spoken length per programme (FULL voiceover
 *   sentence lengths, connectors included).
 * opts.supplied: dashboard programmeTimings [{startSec,endSec}] if present —
 *   an estimate, used as a prior only (see header). Returned verbatim only
 *   when no usable waveform is available.
 * Returns [{startSec,endSec}] contiguous, or null when there is no speech.
 */
/** Valid supplied timings: 1:1 with programmes, finite, ordered,
 * non-overlapping, inside the audio (0.75s container-padding tolerance). */
function validSupplied(supplied, count, durationSec) {
  if (!Array.isArray(supplied) || supplied.length !== count || count < 1) return null;
  const out = [];
  let prevEnd = 0;
  for (const v of supplied) {
    const a = +v?.startSec, b = +v?.endSec;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (a < 0 || b <= a || a < prevEnd - 0.001) return null;
    if (durationSec > 0 && b > durationSec + 0.75) return null;
    out.push({startSec: r3(a), endSec: r3(b)});
    prevEnd = b;
  }
  return out;
}

// v1.5.5 (තුශාන්, 109 again on his PC): the supplied estimate must never
// silently win over a real waveform pause. In v1.5.4 three quiet paths
// returned the supplied timings verbatim — decode failure (handled in
// render.mjs), the confidence gate, and a DP window too narrow when the
// estimate/weights were both off — and every one of them switches the
// programme BEFORE the connector (එදිනම) is spoken, exactly the reported
// fault. Now: if sentence-like pauses exist in the waveform, a boundary
// is placed on one of them (full DP, strong-pause DP, weights-only DP,
// partial-confidence DP, then nearest-pause snap, in that order). The
// supplied estimate is returned only when the waveform has no usable
// pause near the expected boundaries at all, and the caller is told via
// `source` so it can log which path was taken — never silent.
function detectProgrammeSegmentsDetailed(samples, sampleRate, count, opts = {}) {
  const dur = samples && sampleRate ? samples.length / sampleRate
    : (+opts.durationSec || 0);
  const supplied = count >= 1 ? validSupplied(opts.supplied, count, dur) : null;
  if (!samples || !samples.length || count < 1)
    return {segments: supplied, source: supplied ? 'supplied' : null};
  // One sentence carrying two programmes, with no clause split to
  // separate them: there is no sentence-end pause to align to, so do
  // not force a boundary inside the sentence — keep the supplied
  // estimate and say so (source), never silently.
  if (opts.sentenceMismatch && supplied)
    return {segments: supplied, source: 'sentence-mismatch'};
  const span = speechSpan(samples, sampleRate);
  if (!span || span.end - span.start < 0.4)
    return {segments: supplied, source: supplied ? 'supplied' : null};
  const duration = samples.length / sampleRate;
  const spanLen = span.end - span.start;
  if (count === 1) return {source: 'single', segments: [{startSec: r3(span.start),
    endSec: r3(Math.min(duration, span.end))}]};

  // Weights: full-sentence lengths. A missing sentence falls back to a
  // short title/description in the caller, which would drag its expected
  // boundary far too early — clamp every weight to a sane band around
  // the median so one bad field cannot poison the alignment.
  let weights = (opts.weights && opts.weights.length === count)
    ? opts.weights.map(w => Math.max(1, +w || 1)) : Array(count).fill(1);
  const med = [...weights].sort((a, b) => a - b)[Math.floor(count / 2)] || 1;
  if (med > 1) weights = weights.map(w =>
    (w < med * 0.38 || w > med * 3.5) ? med : clamp(w, med * 0.45, med * 2.6));
  const totalW = weights.reduce((a, b) => a + b, 0);
  const byWeightAt = i => {
    let cw = 0; for (let j = 0; j <= i; j++) cw += weights[j];
    return span.start + spanLen * (cw / totalW);
  };
  // Expected boundary i: full-sentence weight share blended with the
  // supplied estimate. Neither dominates — the waveform pause decides.
  const expectedAt = i => {
    if (!supplied) return byWeightAt(i);
    const sup = clamp(supplied[i].endSec, span.start, span.end);
    return byWeightAt(i) * 0.75 + sup * 0.25;
  };
  const expectedDur = i => spanLen * weights[i] / totalW;

  // Candidate sentence-end pauses. TTS sentence pauses run ~0.45-0.55s,
  // intra-sentence (comma) pauses ~0.12-0.16s in the real dashboard audio,
  // so keep short ones as candidates but reward length in the cost —
  // a hard >=0.32s filter can exclude the true boundary and force spill.
  const avgSeg = spanLen / count;
  const win = Math.max(3.5, avgSeg * 0.7);
  const cands = findPauses(samples, sampleRate, 0.10)
    .filter(p => p.mid > span.start + 0.8 && p.mid < span.end - 0.8);
  // Switch just before the next sentence (connector) starts.
  const switchAt = p => clamp(p.end - 0.06, p.start + 0.02, p.end);
  // Speaking-rate consistency, NOT segment length: a 4-second sentence
  // is fine when its script weight is short. What cannot happen is one
  // segment spoken at a wildly different chars/sec rate than the whole
  // narration (109 on තුශාන්'s PC: description-length weights + a
  // supplied boundary at 24.1s made segment 3 run at ~31 chars/s while
  // the narration averages ~18 — the real sentence-end pause at 28.4s
  // was passed over for a 0.34s intra-sentence pause). Log-ratio cost
  // against the expected duration (weight share of the whole span),
  // capped so one bad weight cannot dominate.
  const segCost = (i, from, to) => {
    const exp = Math.max(0.8, expectedDur(i));
    const dev = Math.log(Math.max(0.4, to - from) / exp);
    return Math.min(12, 2.4 * dev * dev);
  };
  // Sentence-end pauses in the real dashboard TTS run 0.60-0.68s,
  // intra-sentence pauses 0.12-0.34s. Reward length non-linearly so a
  // long sentence pause beats a short intra pause even when the
  // supplied estimate and the weights both point early.
  const pauseReward = p =>
    13.0 * Math.pow(Math.min(p.end - p.start, 0.65) / 0.65, 1.6);

  // Joint DP over a candidate list with a given expectation function.
  // Returns chosen candidate objects (one per boundary) or null.
  const runDP = (list, expAt) => {
    const K = count - 1, INF = 1e18;
    if (list.length < K) return null;
    const priorCost = (i, mid) => {
      const sigma = Math.max(1.6, avgSeg * 0.3);
      const d = (mid - expAt(i)) / sigma;
      return 0.15 * d * d;
    };
    let dp = list.map(p => Math.abs(p.mid - expAt(0)) > win ? INF
      : segCost(0, span.start, p.mid) + priorCost(0, p.mid) - pauseReward(p));
    const back = [];
    for (let i = 1; i < K; i++) {
      const ndp = Array(list.length).fill(INF), nb = Array(list.length).fill(-1);
      for (let j = 0; j < list.length; j++) {
        if (Math.abs(list[j].mid - expAt(i)) > win) continue;
        for (let q = 0; q < j; q++) {
          if (dp[q] >= INF) continue;
          if (list[j].mid - list[q].mid < 1.2) continue;
          const c = dp[q] + segCost(i, switchAt(list[q]), list[j].mid)
            + priorCost(i, list[j].mid) - pauseReward(list[j]);
          if (c < ndp[j]) { ndp[j] = c; nb[j] = q; }
        }
      }
      dp = ndp; back.push(nb);
    }
    let best = -1, bv = INF;
    for (let j = 0; j < list.length; j++) {
      if (dp[j] >= INF) continue;
      const c = dp[j] + segCost(K, switchAt(list[j]), span.end);
      if (c < bv) { bv = c; best = j; }
    }
    if (best < 0 || bv >= INF) return null;
    const idx = [best];
    for (let i = K - 2; i >= 0; i--) { best = back[i][best]; idx.unshift(best); }
    if (!idx.every(j => j >= 0)) return null;
    return idx.map(j => list[j]);
  };
  const confident = chosen => {
    let ok = true;
    chosen.forEach((p, i) => {
      if (p.end - p.start < 0.18 && Math.abs(p.mid - expectedAt(i)) > 2.0)
        ok = false;
    });
    const pts = [span.start, ...chosen.map(p => p.mid), span.end];
    for (let i = 0; i < count; i++) {
      const exp = Math.max(0.8, expectedDur(i));
      if (Math.abs(pts[i + 1] - pts[i] - exp) > 0.65 * exp + 1.5) ok = false;
    }
    return ok;
  };
  const toSegments = boundaries => {
    const points = [span.start, ...boundaries, Math.min(duration, span.end)];
    return points.slice(0, -1).map((a, i) => ({
      startSec: r3(a), endSec: r3(Math.max(a + 0.2, points[i + 1])),
    }));
  };
  const fromChosen = (chosen, source) =>
    ({segments: toSegments(chosen.map(switchAt)), source});

  // 1) Full DP, blended expectation — the normal path.
  const full = runDP(cands, expectedAt);
  if (full && confident(full)) return fromChosen(full, 'pause-aligned');
  // 2) Strong sentence pauses only (>=0.25s): if a complete set exists,
  //    it beats the estimate even when script weights look implausible
  //    (missing/short sentence fields) — the old confidence gate threw
  //    exactly these away and fell back to the early supplied switch.
  const strong = runDP(cands.filter(p => p.end - p.start >= 0.25), expectedAt);
  if (strong) return fromChosen(strong, 'pause-aligned');
  // 3) Weights-only expectation (supplied estimate ignored): rescues a
  //    badly-off estimate dragging the window away from the real pause.
  const byW = runDP(cands, byWeightAt);
  if (byW && byW.every(p => p.end - p.start >= 0.18))
    return fromChosen(byW, 'pause-aligned');
  // 4) Partial confidence: most boundaries on real pauses — still far
  //    better than switching on the estimate mid-sentence.
  if (full && full.filter(p => p.end - p.start >= 0.25).length >=
        Math.ceil((count - 1) / 2) &&
      full.every(p => p.end - p.start >= 0.12))
    return fromChosen(full, 'pause-aligned');
  // 5) Snap each expected boundary to the nearest real pause; unsnapped
  //    boundaries keep the blended expectation. Only when at least half
  //    the boundaries snap — otherwise the waveform is not telling us
  //    where sentences end and the estimate is the honest fallback.
  {
    const snapWin = Math.max(2.5, avgSeg * 0.5);
    const usable = cands.filter(p => p.end - p.start >= 0.18);
    const boundaries = []; let prev = span.start, snapped = 0;
    for (let i = 0; i < count - 1; i++) {
      const exp = expectedAt(i);
      let bestP = null, bestD = Infinity;
      for (const p of usable) {
        const d = Math.abs(p.mid - exp);
        if (d < bestD && p.mid > prev + 1.2) { bestD = d; bestP = p; }
      }
      if (bestP && bestD <= snapWin) {
        boundaries.push(switchAt(bestP)); snapped++;
      } else {
        boundaries.push(clamp(exp, prev + 1.2, span.end - 0.8));
      }
      prev = boundaries[boundaries.length - 1];
    }
    if (snapped >= Math.ceil((count - 1) / 2))
      return {segments: toSegments(boundaries), source: 'pause-snapped'};
  }
  // 6) No usable pause: supplied estimate, or weight split without one.
  if (supplied) return {segments: supplied, source: 'supplied'};
  const boundaries = []; let prev = span.start;
  for (let i = 0; i < count - 1; i++) {
    const b = clamp(expectedAt(i), prev + 1.2, span.end - 0.8);
    boundaries.push(b); prev = b;
  }
  return {segments: toSegments(boundaries), source: 'weight-split'};
}

function detectProgrammeSegments(samples, sampleRate, count, opts = {}) {
  return detectProgrammeSegmentsDetailed(samples, sampleRate, count, opts).segments;
}

/* Align selected divisions in PKG.data before the template loads, so the
   visual programme durations and mixAudio share the same segments.
   _origTimings keeps the package's own timings: on re-generate the aligned
   segments must never be re-supplied as if they were the originals. */
/**
 * Relative spoken length per programme for one division.
 * The dashboard package carries the full connected script (scriptSi)
 * and usually each programme's sentence (voiceoverSentenceSi) — but a
 * real package reached තුශාන්'s PC with voiceoverSentenceSi missing, so
 * weights fell back to descriptionSi lengths (all ~150 chars, nothing
 * like the spoken sentences) and, with a supplied boundary at 24.1s,
 * programme 4 switched 4.9s before "එදිනම" was spoken. Prefer the
 * script itself: split scriptSi into sentences; when the count matches
 * the programme count those are the spoken weights (this also reflects
 * a user-edited script, which the per-programme sentences may not).
 * One sentence can also carry TWO programmes ("12/20 බඳුන්ගත වගා
 * පුහුණුව සහ 12/31 දන්සලක් පැවැත්වුණා") — then split clauses on
 * සහ/හා until the count matches. If it still does not match, report
 * mismatch so the aligner does not force a boundary inside a sentence.
 */
function programmeWeightInfo(div) {
  const progs = (div && div.programmes) || [];
  const strip = s => String(s || '').replace(/\s+/g, '').length;
  const script = String((div && div.scriptSi) || '').trim();
  if (script && progs.length) {
    let parts = script.split(/(?<=[.!?])\s+/)
      .map(s => s.trim()).filter(s => strip(s) >= 8);
    const sentenceCount = parts.length;
    let clauseSplit = false;
    while (parts.length < progs.length) {
      let best = -1, bestAt = -1;
      parts.forEach((part, idx) => {
        const m = part.match(/\s+(සහ|හා)\s+/);
        if (m && strip(part.slice(0, m.index)) >= 15 &&
            strip(part.slice(m.index)) >= 15 &&
            strip(part) > (best >= 0 ? strip(parts[best]) : 0)) {
          best = idx; bestAt = m.index;
        }
      });
      if (best < 0) break;
      const part = parts[best];
      parts.splice(best, 1, part.slice(0, bestAt).trim(),
        part.slice(bestAt).trim());
      clauseSplit = true;
    }
    if (parts.length === progs.length)
      return {weights: parts.map(strip), sentenceCount, clauseSplit,
        mismatch: false};
    if (sentenceCount && sentenceCount !== progs.length)
      return {weights: progs.map(p => strip(p.voiceoverSentenceSi ||
        p.voiceoverSi || p.descriptionSi || p.newsLineSi ||
        p.subheadingSi || p.titleSi || '')),
        sentenceCount, clauseSplit, mismatch: sentenceCount < progs.length};
  }
  return {weights: progs.map(p => strip(p.voiceoverSentenceSi ||
    p.voiceoverSi || p.descriptionSi || p.newsLineSi || p.subheadingSi ||
    p.titleSi || '')), sentenceCount: 0, clauseSplit: false,
    mismatch: false};
}
function programmeWeights(div) {
  return programmeWeightInfo(div).weights;
}

async function alignVoiceTimings(codes){
  const OffAC=window.OfflineAudioContext||window.webkitOfflineAudioContext;
  for(const code of codes){
    if(cancelRequested)throw new Error('අවලංගු කළා.');
    const div=(PKG.data.divisions||[]).find(d=>d.code===code);
    const progs=(div&&div.programmes)||[];
    if(!div||!div.audio||!div.audio.file||!progs.length)continue;
    if(!('_origTimings' in div.audio))
      div.audio._origTimings=div.audio.programmeTimings||null;
    // Sentence-exact audio: measured timings, use verbatim.
    if(div.audio.timingsExact===true&&Array.isArray(div.audio._origTimings)&&div.audio._origTimings.length===progs.length){
      div.audio.programmeTimings=div.audio._origTimings;
      console.info('audio-timing',code,'exact-supplied',div.audio._origTimings.map(v=>v.startSec).join(','));
      continue;
    }
    // v1.5.4: supplied timings are an estimate (prior only) — always
    // align against the waveform so the switch lands on the real
    // sentence-end pause, just before the connector starts.
    try{
      const bytes=await PKG.zip.entryBytes(PKG.prefix+div.audio.file);
      if(!bytes)continue;
      let buf=null;
      try{ // decode at 16kHz like the Windows ffmpeg path
        buf=await new OffAC(1,1,16000).decodeAudioData(bytes.slice().buffer);
      }catch(e){ // browser refuses 16kHz: decode at its default rate instead
        const ctx=new (window.AudioContext||window.webkitAudioContext)();
        try{buf=await ctx.decodeAudioData(bytes.slice().buffer);}
        finally{if(ctx.close)ctx.close();}
      }
      const ch=buf.numberOfChannels,mono=new Float32Array(buf.length);
      for(let c=0;c<ch;c++){const d=buf.getChannelData(c);
        for(let i=0;i<buf.length;i++)mono[i]+=d[i]/ch;}
      const winfo=programmeWeightInfo(div);
      const det=detectProgrammeSegmentsDetailed(mono,buf.sampleRate,progs.length,
        {weights:winfo.weights,supplied:div.audio._origTimings,sentenceMismatch:winfo.mismatch});
      if(det.segments){div.audio.programmeTimings=det.segments;div.audio.durationSec=buf.duration;}
      console.info('audio-timing',code,det.source,
        (det.segments||[]).map(v=>v.startSec).join(','));
      if(det.source==='supplied')
        setStatus('⚠ '+code+': හඬේ වාක්‍ය අතර නිහඬ හිඩැස් හමු නොවුණු නිසා ඇස්තමේන්තු timings පාවිච්චි කරනවා — මාරු වීම හඬට හරියටම නොගැලපෙන්න පුළුවන්.');
    }catch(e){if(cancelRequested)throw e;
      // v1.5.5: never silent — supplied estimate would switch early.
      setStatus('⚠ '+code+': හඬ ගොනුව කියවන්න බැරි වුණා — ඇස්තමේන්තු timings පාවිච්චි කරනවා, මාරු වීම හඬට නොගැලපෙන්න පුළුවන්.');}
  }
}

/* ---------------- generate ---------------- */
let busy=false,cancelRequested=false;
$('stop').onclick=()=>{cancelRequested=true;setStatus('⏹ නවත්වමින්…');};
$('gen').onclick=async()=>{
  if(busy||!PKG)return;
  const codes=[...document.querySelectorAll('#divs input:checked')].map(c=>c.value);
  if(!codes.length){setStatus('වසමක්වත් තෝරන්න.');return;}
  if(!anyPartSelected()){setStatus('⚠ වීඩියෝ කොටසක්වත් තෝරා නැත — opening, වසමේ වැඩසටහන්, progress slides යන කොටස් තුනෙන් අඩුම එකක්වත් tick කරන්න.');return;}
  busy=true;cancelRequested=false;$('gen').disabled=true;$('dl').style.display='none';$('stop').style.display='block';
  let wake=null;
  try{
    try{wake=await navigator.wakeLock?.request('screen');}catch(e){}
    const H=+document.querySelector('input[name=q]:checked').value;
    const W=H===1080?1920:1280,parts=selectedParts(),progress=parts.progress,voice=$('voice').checked,cumAll=$('cumulativeAll').checked,sharpen=$('sharpen').checked;
    if(voice&&parts.wasam){ // voice off / wasam part off: no alignment needed
      setStatus('හඬ කාලය වැඩසටහන් වලට ගැලපෙමින්…',3);
      await alignVoiceTimings(codes);
    }
    setStatus('ඡායාරූප සූදානම් කරමින්…',2);
    const files={};
    for(const name of PKG.zip.entries.keys()){
      if(!name.startsWith(PKG.prefix))continue;
      const rel=name.slice(PKG.prefix.length);
      if(!rel||rel.endsWith('/'))continue;
      const bytes=await PKG.zip.entryBytes(name);
      if(bytes)files[rel]=URL.createObjectURL(new Blob([bytes],{type:mimeOf(rel)}));
    }
    if(window.__CDC_PKG__&&window.__CDC_PKG__.files) // re-generate: free old blobs
      Object.values(window.__CDC_PKG__.files).forEach(u=>URL.revokeObjectURL(u));
    window.__CDC_PKG__={data:PKG.data,files};
    const stage=$('stage');stage.style.display='block';
    const url=`template.html?combined=1&divisions=${encodeURIComponent(codes.join(','))}`+
      `&opening=${parts.opening?1:0}&wasam=${parts.wasam?1:0}&progress=${progress?1:0}&voice=${voice?1:0}&cumulative=${cumAll?'all':'selected'}${sharpen?'&sharpen=1':''}&w=${W}&h=${H}&ss=1`;
    await new Promise((resolve,reject)=>{
      stage.onload=resolve;stage.onerror=reject;stage.src=url;
    });
    const tw=stage.contentWindow;
    const t0=Date.now();
    while(!tw.__ready){
      if(tw.__error)throw new Error(tw.__error);
      if(Date.now()-t0>120000)throw new Error('සූදානම් වෙන්න වෙලා වැඩියි');
      await sleep(200);
    }
    const timing=tw.__TIMING__;
    const test=window.__CDC_TEST__||{};
    const totalSec=test.limitSec?Math.min(test.limitSec,timing.totalSec):timing.totalSec;
    const fps=test.fps||24;
    setStatus(`හඬ සකසමින්… (video එක තත්පර ${Math.round(timing.totalSec)}ක්)`,5);
    const audioBuf=await mixAudio(timing,totalSec);
    const canvas=tw.document.getElementById('c');
    const renderFrame=t=>tw.renderFrame(Math.min(t,timing.totalSec-.01));
    const onProg=k=>setStatus(`Video එක හැදෙමින්… ${Math.round(k*100)}%`,5+k*93);
    let blob;
    if(window.VideoEncoder&&window.AudioEncoder&&!test.forceRecorder){
      try{blob=await encodeWebCodecs(canvas,renderFrame,totalSec,fps,W,H,audioBuf,onProg);}
      catch(e){console.warn('WebCodecs failed, MediaRecorder fallback',e);
        setStatus('වෙන විදියකින් හදමින් (ඇත්ත වෙලාවටම හැදෙනවා)…',5);
        blob=await encodeMediaRecorder(canvas,renderFrame,totalSec,fps,audioBuf,onProg);}
    }else{
      blob=await encodeMediaRecorder(canvas,renderFrame,totalSec,fps,audioBuf,onProg);
    }
    const ext=blob.type.includes('webm')?'webm':'mp4';
    const m=PKG.data.month||{};
    const custom=(document.getElementById('customName')||{}).value||'';
    const customBase=custom.trim().replace(/\.(mp4|webm)$/i,'').replace(/[<>:"/\\|?*\u0000-\u001F]/g,'-').replace(/\s+/g,'-');
    const name=customBase?`${customBase}.${ext}`:`CDC-Video-${m.year||''}-${String(m.month||'').padStart(2,'0')}${partsSuffix()}-${H}p.${ext}`;
    const dl=$('dl');
    dl.href=URL.createObjectURL(blob);dl.download=name;dl.style.display='block';
    dl.textContent=`⬇ ${name} download කරන්න (${(blob.size/1048576).toFixed(1)} MB)`;
    window.__LAST_RESULT__={name,size:blob.size,type:blob.type,totalSec};
    setStatus('හරි! Video එක හැදුණා. යට button එක ඔබලා download කරගන්න.',100);
  }catch(e){
    console.error(e);
    setStatus('දෝෂය: '+(e.message||e)+'\nආයෙත් උත්සාහ කරලා බලන්න, නැත්නම් 720p තෝරන්න.');
  }finally{
    busy=false;$('gen').disabled=false;$('stop').style.display='none';
    try{wake&&wake.release();}catch(e){}
  }
};
if('serviceWorker' in navigator&&location.protocol.startsWith('http')){
  navigator.serviceWorker.register('sw.js').catch(()=>{});
}

/* v1.3.6 full editor (web): all displayed text/numbers */
const EDIT_SKIP=new Set(['history','audio','photos','id','schemaVersion','packageType','generatedAt','exportReport']);
function renderEditFields(){
  const box=$('editFields');box.innerHTML='';if(!PKG)return;
  const walk=(v,path)=>{
    if(v==null)return;
    if(Array.isArray(v)){v.forEach((it,i)=>walk(it,path.concat(i)));return}
    if(typeof v==='object'){for(const[k,val]of Object.entries(v)){if(!EDIT_SKIP.has(k))walk(val,path.concat(k))}return}
    const row=document.createElement('div');row.dataset.search=(path.join('.')+' '+v).toLowerCase();
    row.innerHTML=`<label class="note"></label>`;
    row.firstChild.textContent=path.join('.');
    const inp=document.createElement(String(v).length>70?'textarea':'input');
    inp.style.cssText='width:100%;padding:9px;border:1px solid #ccc;border-radius:9px;margin:2px 0 8px';
    inp.dataset.path=path.join('.');inp.value=v;row.appendChild(inp);box.appendChild(row);
  };
  walk(PKG.data.month,['month']);walk(PKG.data.ticker,['ticker']);
  walk(PKG.data.progress,['progress']);walk(PKG.data.divisions,['divisions']);
}
$('editSearch').oninput=()=>{const q=$('editSearch').value.toLowerCase();
  document.querySelectorAll('#editFields>div').forEach(r=>r.style.display=!q||r.dataset.search.includes(q)?'':'none')};
$('saveEdits').onclick=()=>{
  if(!PKG){$('editMsg').textContent='මුලින් zip එකක් තෝරන්න';return}
  let changed=0;
  document.querySelectorAll('#editFields [data-path]').forEach(inp=>{
    const parts=inp.dataset.path.split('.');let o=PKG.data;
    for(let i=0;i<parts.length-1;i++)o=o[Array.isArray(o)?+parts[i]:parts[i]];
    const k=Array.isArray(o)?+parts.at(-1):parts.at(-1);
    const val=typeof o[k]==='number'?Number(inp.value.replace(/,/g,'')):inp.value;
    if(Number.isNaN(val))return;
    if(val!==o[k]){o[k]=val;changed++}
  });
  if(PKG.data.month)PKG.data.month.ym=`${PKG.data.month.year}-${String(PKG.data.month.month).padStart(2,'0')}`;
  $('editMsg').textContent=`✅ සුරැකුවා (${changed}ක් වෙනස්) — video එකට ඇතුළත් වෙනවා.`;
};

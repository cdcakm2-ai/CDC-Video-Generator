// Unicode Sinhala -> FM legacy encoding converter (written for CDC video v16)
// FM fonts (4u-Ananda, 4u-Emanee/FMEmanee, FM Gemunu/Rajantha/...) map Sinhala
// glyphs onto Latin code points in visual order; kombuva (f) precedes consonant.
const FM_CONS={'ක':'l','ඛ':'L','ග':'.','ඝ':'>','ඞ':'`x','ඟ':'Õ','ච':'p','ඡ':'P','ජ':'c','ඣ':'CO','ඤ':'[','ඥ':'{','ට':'g','ඨ':'G','ඩ':'v','ඪ':'V','ණ':'K','ඬ':'~','ත':';','ථ':':','ද':'o','ධ':'O','න':'k','ඳ':'|','ප':'m','ඵ':'M','බ':'n','භ':'N','ම':'u','ඹ':'U','ය':'h','ර':'r','ල':',','ව':'j','ශ':'Y','ෂ':'I','ස':'i','හ':'y','ළ':'<','ෆ':'*'};
const FM_INDEP={'අ':'w','ආ':'wd','ඇ':'we','ඈ':'wE','ඉ':'b','ඊ':'B','උ':'W','ඌ':'W!','ඍ':'R','ඎ':'RD','එ':'t','ඒ':'ta','ඓ':'ft','ඔ':'T','ඕ':'Tda','ඖ':'T!'};
const FM_LIG={'දි':'È','දී':'§','දු':'ÿ','දූ':'¥','ච්':'É','චි':'Ñ','චී':'Ö','ජ්':'Ê','ජි':'ð','ජී':'Ô','බ්':'í','බි':'ì','බී':'î','ම්':'ï','මි':'ñ','මී':'ó','ව්':'õ','වි':'ú','වී':'ù','ඩ්':'â','ඩි':'ä','ඩී':'ã','ධ්':'è','ධි':'ê','ධී':'ë','ට්':'Ü','ටි':'á','ටී':'à','රි':'ß','රී':'Í','රු':'re','රූ':'rE','රැ':'/','රෑ':'?','තු':';=','තූ':';+','ගු':'.=','ගූ':'.+','කු':'l=','කූ':'l+','ශු':'Y=','ශූ':'Y+','භු':'N=','භූ':'N+','ලු':'¨','ලූ':'Æ','ළු':'¿','ඳි':'¢','ඳී':'£','ඳු':'÷','ඳූ':'ª','ඛ්':'Ä','ඛි':'Å','ඛී':'Ç','ඨි':'À','ඨී':'Á','ඡි':'ý','ඡ්':'þ','ඡී':'Â','ථි':'Ó','ථී':'Ò','ඵි':'Ý','ඵී':'Ú','ඬ්':'å','ඬි':'ç','ඬී':'é','ඹ්':'ò','ඹි':'ô','ඹී':'ö','ඞ්':'û','ඞී':'ü','ඪී':'Î','ණි':'‚','ණී':'Œ','ඟු':'Õ='};
const FM_SIGN={'ා':'d','ැ':'e','ෑ':'E','ි':'s','ී':'S','ු':'q','ූ':'Q','ෘ':'D','ෲ':'DD','ෟ':'!','්':'a'};
function fmMixed(t){
  if(!t) return t;
  // v1.3.6 mixed Sinhala+English: Latin runs are wrapped in sentinels so
  // the renderer draws them in a real Latin font — legacy FM fonts map
  // Latin code points to Sinhala glyphs, so raw English would garble.
  // (fmRaw does the Sinhala conversion; digits/punct stay in legacy font.)
  const parts=String(t).split(/([A-Za-z][A-Za-z0-9'&.+\/-]*|\/|'[0-9]{2})/g); // slash+'YY real glyphs, never $/z
  if(parts.length>1)return parts.map((seg,i)=>i%2?'\uE000'+seg+'\uE001':fmRaw(seg)).join('');
  return fmRaw(t);
}
function fmRaw(t){
  if(!t) return t;
  let out='',i=0;const s=[...t];
  while(i<s.length){
    const ch=s[i];
    if(ch==='\u200d'||ch==='\u200c'){i++;continue}
    if(FM_INDEP[ch]!==undefined){out+=FM_INDEP[ch];i++;
      if(s[i]==='ං'){out+='x';i++} if(s[i]==='ඃ'){out+='#';i++} continue}
    if(FM_CONS[ch]!==undefined){
      // collect cluster: cons (hal cons | hal ZWJ cons)*
      let cluster=[ch];i++;
      let finalHal=false;
      while(true){
        if(s[i]==='්'){
          let j=i+1; if(s[j]==='\u200d')j++;
          if(FM_CONS[s[j]]!==undefined){cluster.push(s[j]);i=j+1;continue}
          finalHal=true;i++;break;
        }
        break;
      }
      const sign=s[i];
      const isKombu=['ෙ','ේ','ෛ','ො','ෝ','ෞ'].includes(sign);
      // build core
      let core='';
      if(cluster.length===1&&!isKombu){
        const key=ch+(finalHal?'්':(FM_SIGN[sign]!==undefined?sign:''));
        if(FM_LIG[key]!==undefined){core=FM_LIG[key];if(!finalHal&&FM_SIGN[sign]!==undefined)i++;
          out+=core;
          if(s[i]==='ං'){out+='x';i++} if(s[i]==='ඃ'){out+='#';i++}
          continue;
        }
      }
      // ක්ෂ written explicitly as laI (ක්+ෂ): the Ì ligature glyph reads කේ in 4u fonts. track each consonant's segment
      // start so a kombuva can be placed before the consonant it modifies.
      let lastSegStart=0,lastSegHal=0,lastMerged=false;
      for(let k=0;k<cluster.length;k++){
        const c=cluster[k];
        if(k>0){
          if(c==='ය'){lastSegStart=core.length;lastSegHal=0;lastMerged=false;core+='H';continue}
          if(c==='ර'){lastSegStart=core.length;lastSegHal=0;lastMerged=false;core+='%';continue}
          if(c==='ෂ'&&cluster[k-1]==='ක'){core=core.slice(0,-1)+'laI';lastSegStart=core.length-1;lastSegHal=0;lastMerged=false;continue}
          // v1.5.3 hal ligature: ම්බ is ïn, not uan — the bare 'a' hal
          // sign sat detached/mismatched (නොවැම්බර් hal error). Use the
          // consonant+hal ligature glyph when the font has one.
          const halLig=FM_LIG[cluster[k-1]+'්'],prevGlyph=FM_CONS[cluster[k-1]];
          if(halLig!==undefined&&core.endsWith(prevGlyph)){
            core=core.slice(0,core.length-prevGlyph.length)+halLig;
            lastSegStart=core.length;lastSegHal=0;
          }else{
            lastSegStart=core.length;lastSegHal=1;
            core+='a';
          }
          lastMerged=false;
        }
        if(c==='ර'&&k<cluster.length-1){/* repaya handled below */}
        core+=FM_CONS[c];
      }
      // repaya: ර් before consonant -> ¾ after previous? FM order: previous cons + ¾ + next
      // Our cluster builder put 'ra' for ර්+cons; fix: 'ra' sequence at cluster start/middle
      const repaya=/ra(?=.)/.test(core);
      core=core.replace(/ra(?=.)/g,'¾');
      if(finalHal){
        const lastC2=cluster[cluster.length-1],halLig2=FM_LIG[lastC2+'්'];
        if(cluster.length>1&&halLig2!==undefined&&core.endsWith(FM_CONS[lastC2]))
          core=core.slice(0,core.length-FM_CONS[lastC2].length)+halLig2;
        else core+='a';
      }
      if(isKombu){
        i++;
        const pre=(sign==='ෛ')?'ff':'f';
        const suf={'ෙ':'','ේ':'a','ෛ':'','ො':'d','ෝ':'da','ෞ':'!'}[sign];
        // Kombuva belongs to the LAST consonant of the cluster. In a plain
        // hal cluster (e.g. ස්හේ in කදුරුගස්හේන) it must sit after the hal
        // sign, directly before that consonant: ස් + fහ + a. Putting it
        // before the whole cluster reads ගසේහ්න (wrong). Subjoined ය/ර and
        // merged ක්ෂ keep the kombuva before the whole conjunct.
        const lastC=cluster[cluster.length-1];
        if(cluster.length>1&&!lastMerged&&!repaya&&lastC!=='ය'&&lastC!=='ර'){
          const at=lastSegStart+lastSegHal;
          out+=core.slice(0,at)+pre+core.slice(at)+suf;
        }else{
          out+=pre+core+suf;
        }
      }else if(FM_SIGN[sign]!==undefined&&!finalHal){
        out+=core+FM_SIGN[sign];i++;
      }else{
        out+=core;
      }
      if(s[i]==='ං'){out+='x';i++}
      if(s[i]==='ඃ'){out+='#';i++}
      continue;
    }
    if(ch==='ං'){out+='x';i++;continue}
    if(ch==='ඃ'){out+='#';i++;continue}
    if(ch==='්'){out+='a';i++;continue}
    if(FM_SIGN[ch]!==undefined){out+=FM_SIGN[ch];i++;continue}
    const PUNCT={'%':']','(':'^',')':'&',':':'(',';':'¦',',':'"',"'":'z','/':'$','?':'@','!':'æ','+':'¬','=':'}','.':"'"};
    out+=(PUNCT[ch]!==undefined?PUNCT[ch]:ch);i++;
  }
  return out;
}
// fm() is identity now: template decides Unicode-custom vs legacy per place.
function fm(t){return t}
if(typeof module!=='undefined')module.exports={fm,fmMixed,fmRaw};

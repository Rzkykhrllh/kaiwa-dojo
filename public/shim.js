// Pengganti window.claude.use(...) yang dipakai di artifact: sample (AI), tts (suara), dictation (mic).
(function(){
  const jsonOrThrow = async r => {
    const j = await r.json().catch(() => ({}));
    if(!r.ok) throw {code: j.code || "unavailable", message: j.message};
    return j;
  };

  // ---------- AI ----------
  async function sample(prompt){
    let r; try{ r = await fetch("/api/chat", {method:"POST", headers:{"content-type":"application/json"}, body: JSON.stringify({prompt})}); }
    catch(e){ throw {code:"unavailable"}; }
    return jsonOrThrow(r);
  }
  sample.json = async prompt => {
    const r = await sample(prompt);
    const t = String(r.text || ""); const a = t.indexOf("{"), b = t.lastIndexOf("}");
    if(a < 0 || b <= a) throw {code:"parse"};
    try{ return JSON.parse(t.slice(a, b + 1)); }catch(e){ throw {code:"parse"}; }
  };

  // ---------- Suara (Azure lewat server) ----------
  const stateCbs = []; let seq = 0, cur = null;
  const emit = (state, reason) => stateCbs.forEach(f => { try{ f({state, reason}); }catch(e){} });
  const cache = new Map();
  async function fetchAudio(text, voice, rate){
    const k = [voice, rate, text].join("|");
    if(cache.has(k)) return cache.get(k);
    const r = await fetch("/api/tts", {method:"POST", headers:{"content-type":"application/json"}, body: JSON.stringify({text, voice, rate})});
    if(!r.ok){ const j = await r.json().catch(() => ({})); throw {code: j.code || "unavailable"}; }
    const url = URL.createObjectURL(await r.blob());
    cache.set(k, url); return url;
  }
  const tts = {
    stop(){ seq++; if(cur){ try{ cur.pause(); }catch(e){} cur = null; } emit("idle", "stopped"); },
    onState(f){ stateCbs.push(f); },
    async speak(input, opts = {}){
      const my = ++seq; if(cur){ try{ cur.pause(); }catch(e){} cur = null; }
      const items = (Array.isArray(input) ? input : [input]).map(x => typeof x === "string" ? {text:x} : x)
        .map(x => ({text: x.text, voice: x.voice || opts.voice || "nanami", rate: x.rate || opts.rate || 1}));
      emit("speaking");
      try{
        // ambil kalimat berikutnya sambil yang sekarang diputar
        let next = fetchAudio(items[0].text, items[0].voice, items[0].rate);
        for(let i = 0; i < items.length; i++){
          const url = await next;
          if(my !== seq) throw {code:"viewer_stopped"};
          if(i + 1 < items.length) next = fetchAudio(items[i+1].text, items[i+1].voice, items[i+1].rate);
          const a = new Audio(url); cur = a;
          await new Promise((res, rej) => { a.onended = res; a.onerror = () => rej({code:"playback_failed"}); a.play().catch(() => rej({code:"autoplay_blocked"})); });
          if(my !== seq) throw {code:"viewer_stopped"};
        }
        if(my === seq){ cur = null; emit("idle", "completed"); }
      }catch(e){ if(my === seq) emit("idle", (e && e.code) || "error"); throw e; }
    }
  };

  // ---------- Mic (Web Speech API, jalan di Chrome/Edge/Safari) ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function makeDictation(){
    if(!SR) return null;
    const dcbs = {final:[], partial:[], state:[]}; let rec = null, endWaiters = [];
    const fire = (k, v) => dcbs[k].forEach(f => { try{ f(v); }catch(e){} });
    return {
      onFinal: f => dcbs.final.push(f), onPartial: f => dcbs.partial.push(f), onState: f => dcbs.state.push(f),
      start(o = {}){
        return new Promise((resolve, reject) => {
          if(rec){ resolve(); return; }
          rec = new SR(); rec.lang = o.language || "ja-JP"; rec.continuous = true; rec.interimResults = true;
          rec.onstart = () => { fire("state", {state:"listening"}); resolve(); };
          rec.onresult = ev => {
            let interim = "";
            for(let i = ev.resultIndex; i < ev.results.length; i++){
              const r = ev.results[i];
              if(r.isFinal) fire("final", {text: r[0].transcript}); else interim += r[0].transcript;
            }
            if(interim) fire("partial", {text: interim});
          };
          rec.onerror = ev => { if(ev.error === "not-allowed" || ev.error === "service-not-allowed"){ reject({code:"not_granted"}); } };
          rec.onend = () => { rec = null; fire("state", {state:"idle"}); endWaiters.splice(0).forEach(f => f()); };
          try{ rec.start(); }catch(e){ rec = null; reject({code:"error"}); }
        });
      },
      stop(){ return new Promise(res => { if(!rec){ res(); return; } endWaiters.push(res); try{ rec.stop(); }catch(e){ res(); } }); }
    };
  }

  window.claude = { use: async name => name === "sample" ? sample : name === "tts" ? tts : name === "dictation" ? makeDictation() : null };
})();

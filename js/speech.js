'use strict';

// Static voice picker and player shared by summaries, questions and answers.
function createSpeechPlayer({$,icon,status}) {
  const arkUrl = 'https://ark.cn-beijing.volces.com/api/v3/contents/generations';
  const doubaoVivi = 'zh_female_vv_uranus_bigtts';
  const xiaohe = 'zh_female_xiaohe_uranus_bigtts';
  const voices = {
    'ark-home': {name:'家常',tone:'温柔松弛的女声',speaker:xiaohe,clip:'home',wave:'211288d60a9accec805bf8875003babccfd961',color:'apricot',
      style:'温柔、松弛的普通话女声，像在家和朋友聊天，轻声带笑，自然停连。'},
    'ark-bright': {name:'爽朗',tone:'清亮明快的女声',speaker:'zh_female_cancan_uranus_bigtts',clip:'bright',wave:'1210277f700aafbbba07ae97810099debecc84',color:'azure',
      style:'清亮、有活力的普通话女声，像跟熟人聊天，口吻爽朗，语速轻快，重点清楚。'},
    'ark-vivi': {name:'Vivi',tone:'明亮亲切的女声',clip:'vivi',wave:'499f10c8cb9b980111fc9ab911c9dcdbaaa672',color:'orchid',speaker:doubaoVivi},
    'ark-classic': {name:'初代旁白',tone:'自然亲切的女旁白',color:'slate'},
    [doubaoVivi]: {name:'Vivi',tone:'清晰舒缓的女声',sample:'vv',wave:'bfbb67becbfcb81aaceacda62dcbb6ebddee61',color:'jade'},
    [xiaohe]: {name:'小何',tone:'轻快交谈的女声',sample:'xiaohe',wave:'feba2aacaaeab81cabcbba963d691b7c9ac961',color:'rose'},
  };
  const rates = [0.9,1,1.1,1.25,1.5];
  const isArk = id => id.startsWith('ark-');
  const voiceTitle = id => (isArk(id) ? '方舟' : '豆包') + ' · ' + voices[id].name;
  // Never request the private pack on the public site. Only accept audio bytes, never URLs.
  const packKey = 'khazix-catalog.ark-samples.v1';
  const fileInput = $('voice-file'), importButton = $('voice-import');
  const generated = new Map();
  let pack = null;
  function parsePack(value) {
    const data = JSON.parse(value);
    const clips = {};
    for (const name of ['home','bright','vivi']) {
      const clip = data[name];
      if (typeof clip !== 'string' || clip.length > 666668 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clip)) throw new Error();
      const bytes = atob(clip);
      if (!bytes.startsWith('ID3') && !(bytes.charCodeAt(0) === 255 && (bytes.charCodeAt(1) & 224) === 224)) throw new Error();
      clips[name] = clip;
    }
    return clips;
  }
  try {
    const saved = localStorage.getItem(packKey);
    if (saved) pack = parsePack(saved);
  } catch { /* No usable pack. Fall back to the voice's style. */ }
  function samplePath(id) {
    const voice = voices[id];
    if (voice.sample) return 'audio/' + voice.sample + '.mp3';
    if (pack && voice.clip) return 'data:audio/mpeg;base64,' + pack[voice.clip];
    return generated.get(id);
  }
  const ready = config => isArk(config.voice) ? Boolean(config.arkKey) : Boolean(config.key && isSecureUrl(config.proxy));
  const panel = $('speech-settings-dialog'), form = $('speech-settings-form');
  const storageKey = 'khazix-catalog.seed-audio-settings.v1';
  const defaults = {voice:doubaoVivi,rate:1,key:'',proxy:'',arkKey:'',remember:false,rememberArk:false};
  let speechConfig = {...defaults}, speechPlayback = null, preview = null, held = null;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && typeof saved === 'object') {
      // The first Ark release saved only {key}. Later versions added voice and proxy.
      const firstRelease = typeof saved.key === 'string' && !('voice' in saved) && !('proxy' in saved);
      const clean = value => typeof value === 'string' ? value.trim() : '';
      speechConfig.arkKey = clean(firstRelease ? saved.key : saved.arkKey);
      speechConfig.key = firstRelease ? '' : clean(saved.key);
      speechConfig.proxy = clean(saved.proxy);
      speechConfig.remember = Boolean(speechConfig.key);
      speechConfig.rememberArk = Boolean(speechConfig.arkKey);
      speechConfig.voice = firstRelease ? 'ark-classic' :
        typeof saved.voice === 'string' && Object.hasOwn(voices,saved.voice) ? saved.voice : defaults.voice;
      if (rates.includes(saved.rate)) speechConfig.rate = saved.rate;
    }
  } catch { /* Memory only. */ }
  function storeConfig(config) {
    speechConfig = config;
    refresh();
    const saved = {...config,key:config.remember ? config.key : '',arkKey:config.rememberArk ? config.arkKey : ''};
    try {localStorage.setItem(storageKey,JSON.stringify(saved));return true;}
    catch {notice('本次设置只在本页有效，浏览器中的旧设置可能仍在。',true);return false;}
  }
  function isSecureUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password;
    } catch {return false;}
  }
  function setSpeechButton(button,state = 'idle') {
    if (!button) return;
    const icons = {idle:button.id === 'ai-summary-speak' ? 'i-voice-play' : 'i-volume',loading:'i-loading',playing:'i-pause',paused:'i-voice-play'};
    const labels = {idle:button.dataset.label || '朗读',loading:'取消语音生成',playing:'暂停朗读',paused:'继续朗读'};
    button.dataset.state = state;
    button.innerHTML = icon(icons[state]);
    button.setAttribute('aria-label',labels[state]);
    button.title = labels[state];
    button.setAttribute('aria-pressed',String(state === 'playing'));
  }
  function stopAudio(playback) {
    clearTimeout(playback.timeout);
    clearTimeout(playback.slowTimer);
    playback.detachStream?.();
    playback.controller.abort();
    for (const audio of [playback.audio,playback.preloaded]) {
      if (!audio) continue;
      audio.onended = null;
      audio.onerror = null;
      audio.ontimeupdate = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
  }
  function resetSpeech() {
    const playback = speechPlayback;
    speechPlayback = null;
    if (!playback) return;
    stopAudio(playback);
    releaseUrl(playback.url);
    setSpeechButton(playback.button);
  }
  function toSpeechText(markdown) {
    const text = String(markdown || '')
      .replace(/```(?:[\w-]+)?\n?([\s\S]*?)```/g,'$1')
      .replace(/!\[([^\]]*)\]\([^)]+\)/g,'$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
      .replace(/https?:\/\/[^\s]+/g,'')
      .replace(/<[^>]*>/g,'')
      .replace(/^\s{0,3}#{1,6}\s+/gm,'')
      .replace(/^\s*>\s?/gm,'')
      .replace(/^\s*(?:[-+*]|\d+[.)])\s+/gm,'')
      .replace(/^\s*\|?[\s:|\-]+\|?$/gm,'')
      .replace(/[*_~`]/g,'')
      .replace(/^\s*\|\s*|\s*\|\s*$/gm,'')
      .replace(/\s*\|\s*/g,'，')
      .replace(/\bAPI\b/g,'A P I')
      .replace(/\bAI\b/g,'A I')
      .replace(/\bTTS\b/g,'T T S')
      .replace(/\n{3,}/g,'\n\n')
      .trim();
    return Array.from(text).slice(0,9500).join('');
  }
  // Commit only stable prefixes while the summary is arriving. Use the same cuts
  // for a finished summary, so switching narrators never changes the text offset.
  function splitSpeechText(text,complete = true) {
    const chars = Array.from(text), chunks = [];
    let start = 0;
    while (start < chars.length) {
      const limit = [34,68,116][chunks.length] || 220;
      const end = Math.min(chars.length,start+limit);
      const min = start + (chunks.length ? Math.floor(limit*.55) : 12);
      let boundary = 0, soft = 0;
      for (let i = min-1; i < end; i++) {
        if (/[。！？!?；;\n]/.test(chars[i])) {
          boundary = i+1;
          if (!chunks.length) break;
        } else if (/[，,：:、]/.test(chars[i])) soft = i+1;
      }
      const tail = end === chars.length && (chunks.length > 0 || !boundary);
      if (tail && !complete) break;
      let cut = tail ? end : boundary || soft || end;
      // Keep quotes with the preceding sentence, and avoid splitting Latin words and numbers.
      while (cut < chars.length && /[”’」』）】]/.test(chars[cut])) cut++;
      if (cut === end && cut < chars.length && /[A-Za-z0-9]/.test(chars[cut])) {
        let word = cut;
        while (word > start && /[A-Za-z0-9._%+-]/.test(chars[word-1])) word--;
        if (word > start+6) cut = word;
      }
      const value = chars.slice(start,cut).join('').trim();
      if (value) chunks.push(value);
      start = cut;
      while (start < chars.length && /\s/.test(chars[start])) start++;
    }
    return chunks;
  }
  async function readDoubaoAudio(response,onBytes) {
    if (!response.body) throw new Error('浏览器无法读取豆包语音流。');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parts = [];
    let buffer = '';
    const consume = (block) => {
      const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      for (const line of lines) {
        if (line.startsWith('event:') || line.startsWith(':')) continue;
        const payload = line.startsWith('data:') ? line.slice(5).trim() : line;
        if (!payload || payload === '[DONE]') continue;
        const message = JSON.parse(payload);
        const code = Number(message.code ?? 0);
        if (code !== 0 && code !== 20000000 && message.message !== 'OK') throw new Error(`豆包语音合成失败（${code}），请检查音色权限和额度。`);
        if (typeof message.data === 'string' && message.data) {
          const binary = atob(message.data);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0;i < binary.length;i++) bytes[i] = binary.charCodeAt(i);
          if (bytes.length) {parts.push(bytes);onBytes?.(bytes);}
        }
      }
    };
    while (true) {
      const {done,value} = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(),{stream:!done});
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      for (const block of blocks) consume(block);
      if (done) break;
    }
    if (buffer.trim()) consume(buffer);
    if (!parts.length) throw new Error('豆包语音未返回音频数据。');
    return new Blob(parts,{type:'audio/mpeg'});
  }
  function releaseUrl(url) {
    if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
  }
  function speechError(error,session) {
    if (session.timedOut) return '语音生成超时，请稍后重试。';
    if (error.name === 'NotAllowedError') return '浏览器暂停了自动播放，请点击播放按钮继续。';
    if (error instanceof TypeError) return isArk(session.config.voice) ? '无法连接火山方舟，请检查网络。' : '无法连接豆包语音，请检查 Worker 地址和网络。';
    if (error instanceof SyntaxError) return '语音接口返回的数据无法识别。';
    return error.message;
  }
  function arkBody(session,text) {
    const voice = voices[session.config.voice];
    const content = [];
    if (voice.speaker) {
      const url = pack && voice.style ? 'data:audio/mp3;base64,' + pack[voice.clip] : 'speaker://' + voice.speaker;
      const style = voice.style || '用亲切、明亮的普通话，像和朋友分享自己的见闻，语气有轻重。';
      content.push({type:'text',text:`只要一位成年女性的清晰干声，音色绑定 @音频1。${style} 不要音乐、环境声、音效或评论。只逐字朗读以下正文一次，不要增减或改写：\n\n${text}`});
      content.push({type:'audio_url',audio_url:{url},role:'reference_audio'});
    } else {
      // Keep the original narration style with the requested female voice.
      content.push({type:'text',text:`一位语气自然、清晰、亲切的成年女性中文旁白，以中等语速朗读以下内容。不要添加背景音乐、音效、评论或额外内容：\n\n${text}`});
    }
    return {model:'doubao-seed-audio-1-5-261128',content,output_format:'mp3',
      audio_config:{sample_rate:44100,speech_rate:0,loudness_rate:0,pitch_rate:0}};
  }
  async function requestSpeechChunk(session,text,onBytes) {
    const {voice,key,arkKey,proxy} = session.config;
    const ark = isArk(voice);
    const provider = ark ? '火山方舟' : '豆包语音';
    session.timedOut = false;
    session.timeout = setTimeout(() => {session.timedOut = true;session.controller.abort();},ark ? 165000 : 120000);
    try {
      const body = ark ? arkBody(session,text) : {
        user:{uid:'khazix-catalog'},namespace:'BidirectionalTTS',
        req_params:{text,speaker:voice,audio_params:{format:'mp3',sample_rate:24000,speech_rate:0,loudness_rate:0}},
      };
      const auth = ark ? {Authorization:'Bearer '+arkKey} : {'X-Api-Key':key,'X-Api-Resource-Id':'seed-tts-2.0'};
      const response = await fetch(ark ? arkUrl : proxy,{
        method:'POST',signal:session.controller.signal,redirect:'error',credentials:'omit',
        headers:{'Content-Type':'application/json',...auth},body:JSON.stringify(body),
      });
      if (!response.ok) {
        const errors = {400:'请求未被接受，请检查模型和音色。',401:'密钥无效或已过期，请检查连接设置。',403:'没有使用权限，请确认模型已开通。',404:'服务或模型不存在，请检查连接设置。',429:'额度不足或请求过于频繁，请稍后重试。'};
        throw new Error(provider + (errors[response.status] || `暂时不可用（HTTP ${response.status}）。`));
      }
      if (!ark) return await readDoubaoAudio(response,onBytes);
      const tracks = (await response.json())?.content?.audios;
      const url = (Array.isArray(tracks) ? tracks[0] : tracks)?.url;
      if (!isSecureUrl(url)) throw new Error('方舟未返回可播放的 HTTPS 音频地址。');
      return url;
    } finally {clearTimeout(session.timeout);}
  }
  const summaryButton = $('ai-summary-speak');
  let draft = null, draftLength = 0;
  const live = playback => playback.button === summaryButton && draft !== null;
  function reportPlaying(playback) {
    const count = live(playback) ? ' 段 · 总结生成中' : ' / ' + playback.chunks.length + ' 段';
    status(`${voiceTitle(playback.config.voice)} 正在朗读 · 第 ${playback.index+1}${count} · 首声 ${playback.firstSound}s`);
  }
  function updateSummary(text,complete) {
    const current = speechPlayback;
    if (complete && !draft) return false;
    // The first phrase is time sensitive. Batch subsequent deltas.
    if (!complete && draft?.length && text.length < draftLength+20) return false;
    draftLength = text.length;
    const chunks = splitSpeechText(toSpeechText(text),complete);
    draft = complete ? null : chunks;
    summaryButton.hidden = !chunks.length;
    if (current?.button !== summaryButton) return false;
    const committed = current.index + (current.waiting ? 0 : current.next ? 2 : 1);
    // A closing quote can arrive in a separate delta after the sentence terminator.
    const spoken = chunk => chunk?.replace(/[”’」』）】]+$/u,'');
    if (current.chunks.slice(0,committed).some((chunk,i) => spoken(chunks[i]) !== spoken(chunk))) {
      resetSpeech();
      status('总结内容已调整，点击播放可朗读最新版本。');
      return true;
    }
    current.chunks = chunks;
    if (current.waiting) {
      if (current.index < chunks.length) playSpeech(current);
      else if (complete) {resetSpeech();status('');}
    } else if (current.state === 'playing') {
      if (complete) reportPlaying(current);
      prefetch(current);
    }
    return true;
  }
  function cancelSummary() {
    draft = null;
    resetSpeech();
  }
  function prefetch(playback) {
    if (speechPlayback !== playback || playback.streaming || playback.next || playback.state !== 'playing') return;
    const text = playback.chunks[playback.index+1];
    if (!text) return;
    playback.next = requestSpeechChunk(playback,text).then(result => {
      // Ark returns a URL. Download it during this segment, then reuse the
      // same audio element when advancing. No credentials go to the media host.
      if (typeof result === 'string' && speechPlayback === playback) {
        const audio = playback.preloaded = new Audio();
        audio.preload = 'auto';
        audio.src = result;
      }
      return result;
    }).catch(error => error);
  }
  function failSpeech(playback,error) {
    if (speechPlayback !== playback) return;
    resetSpeech();
    status(speechError(error,playback),true);
  }
  // Feed MP3 frames to the browser as SSE data arrives. The same response also
  // provides a Blob for browsers that fail to open the stream. Never re-bill.
  function streamFirstChunk(playback,audio,text) {
    const source = new MediaSource(), queue = [];
    let buffer, finished = false, fallback = false;
    const active = () => speechPlayback === playback && playback.audio === audio && !fallback;
    function detach() {
      queue.length = 0;
      source.removeEventListener('sourceopen',open);
      buffer?.removeEventListener('updateend',pump);
      buffer?.removeEventListener('error',recover);
      playback.detachStream = null;
    }
    function recover() {
      if (!active()) return;
      fallback = true;
      detach();
      if (playback.firstSound && audio.currentTime > 0) {
        failSpeech(playback,new Error('音频流中断，请重新播放。'));
        return;
      }
      audio.onerror = null;
      request.then(blob => {
        if (!blob || speechPlayback !== playback || playback.audio !== audio) return;
        releaseUrl(playback.url);
        playback.url = URL.createObjectURL(blob);
        audio.onerror = () => failSpeech(playback,new Error('音频加载失败，请稍后重试。'));
        audio.src = playback.url;
        if (playback.state !== 'paused') playSpeech(playback);
      });
    }
    function pump() {
      if (!active() || !buffer || buffer.updating || source.readyState !== 'open') return;
      try {
        if (queue.length) buffer.appendBuffer(queue.shift());
        else if (finished) {source.endOfStream();detach();}
      } catch {recover();}
    }
    function open() {
      try {
        buffer = source.addSourceBuffer('audio/mpeg');
        buffer.addEventListener('updateend',pump);
        buffer.addEventListener('error',recover);
        pump();
      } catch {recover();}
    }
    playback.detachStream = detach;
    source.addEventListener('sourceopen',open,{once:true});
    playback.streaming = true;
    const request = requestSpeechChunk(playback,text,bytes => {
      if (active()) {queue.push(bytes);pump();}
    }).then(blob => {
      playback.streaming = false;
      finished = true;
      pump();
      prefetch(playback);
      return blob;
    },error => failSpeech(playback,error));
    audio.onerror = recover;
    playback.url = URL.createObjectURL(source);
    audio.src = playback.url;
    // If attaching the stream fails, the Blob path will own the next play().
    return () => fallback;
  }
  function pauseSpeech(playback) {
    playback.state = 'paused';
    clearTimeout(playback.slowTimer);
    playback.audio?.pause();
    setSpeechButton(playback.button,'paused');
    status('已暂停朗读。');
  }
  async function playSpeech(playback) {
    const {button,chunks,index} = playback;
    playback.state = 'loading';
    setSpeechButton(button,'loading');
    playback.waiting = index >= chunks.length;
    if (playback.waiting) {
      if (live(playback)) status('正在等下一句总结…');
      else {resetSpeech();status('');}
      return;
    }
    let recovering;
    try {
      if (!playback.audio) {
        const ark = isArk(playback.config.voice);
        if (!playback.firstSound) {
          playback.started = performance.now();
          status(ark ? '正在合成首句…' : '正在连接豆包语音…');
          if (ark) playback.slowTimer = setTimeout(() => {
            if (speechPlayback === playback && playback.state === 'loading') status('方舟正在生成首句。想更快开口，可切换到豆包 Vivi 或小何。');
          },4500);
        } else status(`正在准备第 ${index+1} 段…`);
        // Warm segments have already been downloaded from the SSE endpoint.
        const progressive = !ark && !playback.next && window.MediaSource?.isTypeSupported?.('audio/mpeg');
        let result;
        if (!progressive) {
          result = await (playback.next || requestSpeechChunk(playback,chunks[index]));
          if (speechPlayback !== playback) return;
          playback.next = null;
          if (result instanceof Error) throw result;
        }
        const warm = playback.preloaded;
        playback.preloaded = null;
        const audio = playback.audio = warm || new Audio();
        audio.onended = () => {
          if (speechPlayback !== playback || playback.audio !== audio) return;
          playback.detachStream?.();
          releaseUrl(playback.url);
          playback.url = null;
          playback.audio = null;
          playback.index++;
          playSpeech(playback);
        };
        if (progressive) recovering = streamFirstChunk(playback,audio,chunks[index]);
        else {
          audio.onerror = () => {
            if (playback.audio === audio) failSpeech(playback,new Error('音频加载失败，请稍后重试。'));
          };
          playback.url = typeof result === 'string' ? result : URL.createObjectURL(result);
          if (!warm || warm.error) audio.src = playback.url;
        }
      }
      if (panel.open) {held = playback;pauseSpeech(playback);return;}
      const audio = playback.audio;
      audio.playbackRate = speechConfig.rate;
      await audio.play();
      if (speechPlayback !== playback || playback.audio !== audio || playback.state === 'paused' || recovering?.()) return;
      clearTimeout(playback.slowTimer);
      playback.firstSound ??= ((performance.now()-playback.started)/1000).toFixed(1);
      playback.state = 'playing';
      setSpeechButton(button,'playing');
      reportPlaying(playback);
      prefetch(playback);
    } catch (error) {
      if (speechPlayback !== playback || playback.state === 'paused' || recovering?.()) return;
      if (error.name === 'NotAllowedError' && playback.audio) {
        pauseSpeech(playback);
        status(speechError(error,playback),true);
      } else failSpeech(playback,error);
    }
  }
  function startSpeech(button,chunks,index = 0,paused = false) {
    resetSpeech();
    const playback = {button,chunks,index,config:speechConfig,controller:new AbortController()};
    speechPlayback = playback;
    if (paused) pauseSpeech(playback);
    else playSpeech(playback);
  }
  function speak(text,button) {
    const current = speechPlayback;
    if (current?.button === button) {
      if (current.state === 'loading') {resetSpeech();status('已取消语音生成。');}
      else if (current.state === 'playing') pauseSpeech(current);
      else if (!ready(speechConfig)) openPicker(true);
      else playSpeech(current);
      return;
    }
    if (!ready(speechConfig)) {openPicker(true);return;}
    const chunks = button === summaryButton && draft ? draft : splitSpeechText(toSpeechText(text));
    if (chunks.length) startSpeech(button,chunks);
  }

  // A preview never selects a voice. Only the text side of the row changes the reader.
  const rows = new Map();
  const generate = $('speech-generate');
  function notice(message = '',error = false) {
    $('speech-settings-status').textContent = message;
    $('speech-settings-status').dataset.error = String(error);
  }
  function refresh() {
    const selected = speechConfig.voice;
    const title = voiceTitle(selected);
    for (const button of [$('speech-global-settings'),$('speech-quick-voice')]) {
      button.querySelector('.voice-caption').textContent = title;
      button.setAttribute('aria-label','切换朗读音色，当前为'+title);
      button.disabled = false;
    }
    for (const [id,row] of rows) {
      row.querySelector('.voice-choice').setAttribute('aria-pressed',String(id === selected));
    }
    for (const speed of $('speech-rate').children) speed.setAttribute('aria-pressed',String(Number(speed.value) === speechConfig.rate));
  }
  function setPreviewState(id,state) {
    const row = rows.get(id), button = row.querySelector('.voice-listen');
    const active = state !== 'idle';
    const online = !samplePath(id);
    const glyph = active ? (state === 'loading' ? 'i-loading' : 'i-stop') : online ? 'i-sparkles' : 'i-voice-play';
    button.innerHTML = icon(glyph);
    const label = active ? '停止试听' : online ? '查看'+voiceTitle(id)+'在线试读说明' : '试听'+voiceTitle(id);
    button.setAttribute('aria-label',label);
    button.title = label;
    row.dataset.preview = state;
    if (!active) row.querySelectorAll('.elapsed').forEach(bar => bar.classList.remove('elapsed'));
  }
  function stopPreview() {
    if (preview) {
      stopAudio(preview);
      setPreviewState(preview.id,'idle');
      preview = null;
    }
    generate.hidden = true;
    generate.value = '';
    notice();
  }
  async function listen(id,confirmed = false) {
    const stop = preview?.id === id;
    stopPreview();
    if (stop) return;
    const voice = voices[id];
    if (!samplePath(id) && !confirmed) {
      const detail = voice.speaker ? '使用预置女声。' : '保留原站旁白风格，使用女声。';
      notice(voiceTitle(id) + ' · ' + detail + (speechConfig.arkKey ? '确认后将试读一句短文。' : '在线试读需在连接设置中填写方舟密钥。'));
      generate.value = id;
      generate.hidden = !speechConfig.arkKey;
      $('speech-settings-status').scrollIntoView({block:'nearest'});
      return;
    }
    const session = preview = {id,config:{...speechConfig,voice:id},controller:new AbortController()};
    setPreviewState(id,'loading');
    try {
      if (!samplePath(id)) {
        const url = await requestSpeechChunk(session,'你有没有发现，最近的人工智能工具越来越多了？');
        if (preview !== session) return;
        generated.set(id,url);
      }
      const audio = session.audio = new Audio(samplePath(id));
      audio.playbackRate = speechConfig.rate;
      const bars = rows.get(id).querySelectorAll('.voice-wave i');
      audio.ontimeupdate = () => {
        if (preview !== session || !audio.duration) return;
        const progress = bars.length * audio.currentTime / audio.duration;
        bars.forEach((bar,index) => bar.classList.toggle('elapsed',index < progress));
      };
      audio.onended = () => {if (preview === session) stopPreview();};
      audio.onerror = () => {
        if (preview !== session) return;
        generated.delete(id);
        stopPreview();
        notice('样音无法播放，请检查音频是否可用。',true);
      };
      await audio.play();
      if (preview === session) setPreviewState(id,'playing');
    } catch (error) {
      if (preview !== session) return;
      stopPreview();
      notice(speechError(error,session),true);
    }
  }
  function choose(voice) {
    stopPreview();
    if (voice === speechConfig.voice) {panel.close();return;}
    const current = speechPlayback;
    const resume = current && (current === held || current.state === 'loading');
    const saved = storeConfig({...speechConfig,voice});
    held = null;
    if (current) {
      // Keep the old chunk index even if the other provider still needs a key.
      startSpeech(current.button,current.chunks,current.index,true);
      if (!ready(speechConfig)) {showSettings(true);return;}
      if (resume) held = speechPlayback;
      else status('音色已切换，继续时从本段开头朗读。');
    }
    if (saved) panel.close();
  }
  for (const [id,voice] of Object.entries(voices)) {
    const row = document.createElement('div');
    row.className = 'voice-row';
    row.dataset.color = voice.color;
    const waveform = voice.wave ? Array.from(voice.wave,h => `<i style="height:${3+parseInt(h,16)*1.4}px"></i>`).join('') : '';
    const name = voice.name === 'Vivi' ? (isArk(id) ? '方舟 Vivi' : '豆包 Vivi') : voice.name;
    row.innerHTML = `<button type="button" class="voice-listen"></button>
      <button type="button" class="voice-choice" value="${id}" aria-label="选择${voiceTitle(id)}">
        <span class="voice-text"><strong>${name}</strong><span>${voice.tone}</span></span>
        <span class="voice-wave" aria-hidden="true">${waveform}</span>
        <span class="voice-source" hidden>${voice.style ? '风格女声' : '预置女声'}</span>
        <span class="voice-tick">${icon('i-voice-check')}</span>
      </button>`;
    rows.set(id,row);
    setPreviewState(id,'idle');
    row.querySelector('.voice-listen').addEventListener('click',() => listen(id));
    row.querySelector('.voice-choice').addEventListener('click',() => choose(id));
    $(isArk(id) ? 'ark-voices' : 'doubao-voices').append(row);
  }
  for (const rate of rates) {
    const button = document.createElement('button');
    button.type = 'button';
    button.value = rate;
    button.textContent = rate+'×';
    button.addEventListener('click',() => {
      storeConfig({...speechConfig,rate});
      if (preview?.audio) preview.audio.playbackRate = rate;
      if (speechPlayback?.audio) speechPlayback.audio.playbackRate = rate;
    });
    $('speech-rate').append(button);
  }
  function updateSamples() {
    generated.clear();
    importButton.textContent = pack ? '移除样音' : '导入样音';
    for (const [id,row] of rows) {
      if (!isArk(id)) continue;
      setPreviewState(id,'idle');
      const noClip = voices[id].clip && !pack;
      row.querySelector('.voice-wave').hidden = Boolean(noClip);
      row.querySelector('.voice-source').hidden = !noClip;
    }
    updateNote();
  }
  function updateNote() {
    const action = speechPlayback ? '换声会从本段开头重新合成并计费。' : '点名称切换，点星形查看在线试读说明。';
    $('speech-note').textContent = action + (pack ? '家常和爽朗朗读时会向方舟发送参考声。' : '可导入方舟样音包，仅保存在此浏览器。');
  }
  function changeSamples(next) {
    stopPreview();
    // A cached segment must not resume with the previous reference after a change.
    if (speechPlayback && voices[speechConfig.voice].style) {
      held = null;
      const {button,chunks,index} = speechPlayback;
      startSpeech(button,chunks,index,true);
    }
    pack = next;
    updateSamples();
  }
  importButton.addEventListener('click',() => {
    if (!pack) {fileInput.click();return;}
    changeSamples(null);
    try {
      localStorage.removeItem(packKey);
      notice('已移除浏览器中的样音，家常和爽朗改用预置女声朗读。');
    } catch {notice('已在本页移除样音，请在浏览器中清除本站数据。',true);}
  });
  fileInput.addEventListener('change',async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    importButton.disabled = true;
    let clips;
    try {
      if (file.size > 2100000) throw new Error();
      clips = parsePack(await file.text());
      const decoder = new OfflineAudioContext(1,1,24000);
      for (const clip of Object.values(clips)) {
        const bytes = Uint8Array.from(atob(clip),ch => ch.charCodeAt(0));
        const audio = await decoder.decodeAudioData(bytes.buffer);
        if (audio.duration < 2 || audio.duration > 30) throw new Error();
      }
    } catch {
      notice('无法导入。请选择包含家常、爽朗和 Vivi 的方舟样音包 JSON 文件。',true);
      return;
    } finally {importButton.disabled = false;}
    if (!panel.open || $('speech-picker').hidden) return;
    changeSamples(clips);
    try {
      localStorage.setItem(packKey,JSON.stringify(clips));
      notice('已导入 3 段样音。播放键可免费试听，方舟 Vivi 朗读仍用预置音色。');
    } catch {notice('已导入样音，浏览器空间不足或存储受限，仅在本页有效。',true);}
  });
  function showPicker() {
    form.hidden = true;
    $('speech-picker').hidden = false;
    $('speech-connections').hidden = false;
    $('speech-back').hidden = true;
    $('speech-settings-heading').textContent = '朗读音色';
    updateNote();
    $('speech-key').value = $('speech-ark-key').value = '';
    panel.scrollTop = 0;
    notice();
  }
  function showSettings(required = false) {
    stopPreview();
    form.hidden = false;
    $('speech-picker').hidden = true;
    $('speech-connections').hidden = true;
    $('speech-back').hidden = false;
    $('speech-settings-heading').textContent = '连接设置';
    $('speech-key').value = speechConfig.key;
    $('speech-ark-key').value = speechConfig.arkKey;
    $('speech-proxy').value = speechConfig.proxy;
    $('speech-remember').checked = speechConfig.remember;
    $('speech-remember-ark').checked = speechConfig.rememberArk;
    panel.scrollTop = 0;
    if (required) notice(isArk(speechConfig.voice) ? '请先填写火山方舟 API Key。' : '请先填写豆包语音 API Key 和 Worker 地址。');
    if (panel.open) $(isArk(speechConfig.voice) ? 'speech-ark-key' : 'speech-key').focus();
  }
  function openPicker(required = false) {
    if (panel.open) return;
    if (speechPlayback?.state === 'playing' || (speechPlayback?.state === 'loading' && speechPlayback.audio)) {
      held = speechPlayback;
      pauseSpeech(held);
    }
    showPicker();
    if (required) showSettings(true);
    panel.showModal();
    if (required) $(isArk(speechConfig.voice) ? 'speech-ark-key' : 'speech-key').focus();
  }
  panel.addEventListener('close',() => {
    stopPreview();
    updateSamples();
    $('speech-key').value = $('speech-ark-key').value = '';
    if (held && held === speechPlayback && ready(speechConfig)) playSpeech(held);
    held = null;
  });
  $('speech-quick-voice').addEventListener('click',() => openPicker());
  $('speech-global-settings').addEventListener('click',() => openPicker());
  $('speech-connections').addEventListener('click',() => showSettings());
  $('speech-back').addEventListener('click',() => {showPicker();$('speech-connections').focus();});
  $('speech-settings-close').addEventListener('click',() => panel.close());
  generate.addEventListener('click',() => {if (generate.value) listen(generate.value,true);});
  form.addEventListener('submit',event => {
    event.preventDefault();
    const key = $('speech-key').value.trim(), proxy = $('speech-proxy').value.trim(), arkKey = $('speech-ark-key').value.trim();
    if ((key || proxy) && !isSecureUrl(proxy)) {
      notice('豆包语音需要有效的 Worker HTTPS 地址。',true);
      $('speech-proxy').focus();
      return;
    }
    const config = {...speechConfig,key,proxy,arkKey,remember:$('speech-remember').checked,rememberArk:$('speech-remember-ark').checked};
    const current = speechPlayback;
    const changed = isArk(config.voice) ? arkKey !== speechConfig.arkKey : key !== speechConfig.key || proxy !== speechConfig.proxy;
    if (arkKey !== speechConfig.arkKey) updateSamples();
    const saved = storeConfig(config);
    if (current && changed) {
      held = null;
      startSpeech(current.button,current.chunks,current.index,true);
    }
    if (!saved) return;
    showPicker();
    notice(ready(config) ? '已保存连接设置。' : '已保存。当前音色还需配置相应服务才能朗读。');
    $('speech-connections').focus();
  });
  $('speech-forget').addEventListener('click',() => {
    held = null;
    resetSpeech();
    pack = null;
    updateSamples();
    speechConfig = {...defaults};
    refresh();
    showSettings();
    try {
      localStorage.removeItem(storageKey);
      localStorage.removeItem(packKey);
      notice('已清除本机语音配置。');
    } catch {notice('已清除本页配置，请在浏览器中清除本站数据。',true);}
  });
  updateSamples();
  // The optional development pack is gitignored and never fetched from GitHub Pages.
  if (!pack && ['127.0.0.1','localhost'].includes(location.hostname)) {
    fetch('audio/local/方舟样音包.json',{mode:'same-origin',redirect:'error'})
      .then(response => response.ok ? response.text() : null)
      .then(value => {
        if (value && !pack && !preview && !speechPlayback) {
          pack = parsePack(value);
          updateSamples();
        }
      }).catch(() => {}); // A fresh checkout can run without private files.
  }
  refresh();
  $('ai-summary-speak').addEventListener('click',event => speak($('ai-output').textContent,event.currentTarget));
  if (location.hash === '#voices') openPicker();
  return {speak,setSpeechButton,resetSpeech,updateSummary,cancelSummary};
}

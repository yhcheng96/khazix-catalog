'use strict';

// Static voice picker and player shared by summaries, questions and answers.
function createSpeechPlayer({$,icon,status}) {
  const arkUrl = 'https://ark.cn-beijing.volces.com/api/v3/contents/generations';
  const doubaoVivi = 'zh_female_vv_uranus_bigtts';
  const voices = {
    'ark-home': {name:'家常',tone:'自然松弛',clip:'home',wave:'211288d60a9accec805bf8875003babccfd961',color:'apricot',
      style:'用放松的北方普通话，像和朋友分享刚刚发生的事。中音偏低，温厚，轻声带笑，自然停连。'},
    'ark-bright': {name:'爽朗',tone:'利落明快',clip:'bright',wave:'1210277f700aafbbba07ae97810099debecc84',color:'azure',
      style:'用北方普通话，中低声区带一点沙，像跟熟人聊天，口吻爽朗，语速轻快，重点清楚。'},
    'ark-vivi': {name:'Vivi',tone:'明亮亲切',clip:'vivi',wave:'499f10c8cb9b980111fc9ab911c9dcdbaaa672',color:'orchid',speaker:doubaoVivi},
    'ark-classic': {name:'初代旁白',tone:'原站提示词 · 声线可变',color:'slate'},
    [doubaoVivi]: {name:'Vivi',tone:'清晰舒缓',sample:'vv',wave:'bfbb67becbfcb81aaceacda62dcbb6ebddee61',color:'jade'},
    zh_female_xiaohe_uranus_bigtts: {name:'小何',tone:'轻快交谈',sample:'xiaohe',wave:'feba2aacaaeab81cabcbba963d691b7c9ac961',color:'rose'},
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
    playback.controller.abort();
    if (playback.audio) {
      playback.audio.onended = null;
      playback.audio.onerror = null;
      playback.audio.ontimeupdate = null;
      playback.audio.pause();
      playback.audio.removeAttribute('src');
      playback.audio.load();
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
  function splitSpeechText(text) {
    const chunks = [];
    let current = '';
    const size = (value) => Array.from(value).length;
    const limit = () => chunks.length ? 220 : 150;
    const flush = () => {if (current.trim()) chunks.push(current.trim());current = '';};
    for (const raw of text.split(/\n+/)) {
      let rest = raw.trim();
      if (!rest) continue;
      if (current && size(current)+size(rest)+1 > limit()) flush();
      while (size(rest) > limit()) {
        if (current) flush();
        const characters = Array.from(rest);
        const maximum = limit();
        let cut = maximum;
        for (let i = maximum;i >= Math.floor(maximum*.55);i--) {
          if (/[。！？!?；;]/.test(characters[i-1])) {cut = i;break;}
        }
        if (cut === maximum && !/[。！？!?；;]/.test(characters[maximum-1])) {
          for (let i = maximum;i >= Math.floor(maximum*.7);i--) {
            if (/[，,、]/.test(characters[i-1])) {cut = i;break;}
          }
        }
        chunks.push(characters.slice(0,cut).join('').trim());
        rest = characters.slice(cut).join('').trim();
      }
      if (rest) current = current ? `${current}\n${rest}` : rest;
    }
    flush();
    return chunks;
  }
  async function readDoubaoAudio(response) {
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
          parts.push(bytes);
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
    if (voice.style || voice.speaker) {
      const url = voice.speaker ? 'speaker://' + voice.speaker :
        pack && 'data:audio/mp3;base64,' + pack[voice.clip];
      const style = voice.style || '用亲切、明亮的普通话，像和朋友分享自己的见闻，语气有轻重。';
      const binding = url ? '音色绑定 @音频1。' : '由一位成年男性朗读。';
      content.push({type:'text',text:`只要一位说话人的清晰干声。${binding}${style} 不要音乐、环境声、音效或评论。只逐字朗读以下正文一次，不要增减或改写：\n\n${text}`});
      if (url) content.push({type:'audio_url',audio_url:{url},role:'reference_audio'});
    } else {
      // Original site narration (24649c9) did not specify a speaker.
      content.push({type:'text',text:`一位语气自然、清晰、亲切的成年中文旁白，以中等语速朗读以下内容。不要添加背景音乐、音效、评论或额外内容：\n\n${text}`});
    }
    return {model:'doubao-seed-audio-1-5-261128',content,output_format:'mp3',
      audio_config:{sample_rate:44100,speech_rate:0,loudness_rate:0,pitch_rate:0}};
  }
  async function requestSpeechChunk(session,text) {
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
      if (!ark) return await readDoubaoAudio(response);
      const tracks = (await response.json())?.content?.audios;
      const url = (Array.isArray(tracks) ? tracks[0] : tracks)?.url;
      if (!isSecureUrl(url)) throw new Error('方舟未返回可播放的 HTTPS 音频地址。');
      return url;
    } finally {clearTimeout(session.timeout);}
  }
  function pauseSpeech(playback) {
    playback.state = 'paused';
    playback.audio?.pause();
    setSpeechButton(playback.button,'paused');
    status('已暂停朗读。');
  }
  async function playSpeech(playback) {
    const {button,chunks,index} = playback;
    playback.state = 'loading';
    setSpeechButton(button,'loading');
    try {
      if (!playback.audio) {
        status(`正在准备第 ${index+1}/${chunks.length} 段…`);
        const result = await (playback.next || requestSpeechChunk(playback,chunks[index]));
        if (speechPlayback !== playback) return;
        playback.next = null;
        if (result instanceof Error) throw result;
        const audio = playback.audio = new Audio();
        playback.url = typeof result === 'string' ? result : URL.createObjectURL(result);
        audio.src = playback.url;
        audio.onended = () => {
          if (speechPlayback !== playback) return;
          releaseUrl(playback.url);
          playback.url = null;
          playback.audio = null;
          playback.index++;
          if (playback.index === chunks.length) {resetSpeech();status('');}
          else playSpeech(playback);
        };
        audio.onerror = () => {
          if (speechPlayback !== playback) return;
          resetSpeech();
          status('音频加载失败，请稍后重试。',true);
        };
      }
      if (panel.open) {held = playback; pauseSpeech(playback);return;}
      const audio = playback.audio;
      audio.playbackRate = speechConfig.rate;
      await audio.play();
      if (speechPlayback !== playback || playback.audio !== audio || playback.state === 'paused') return;
      playback.state = 'playing';
      setSpeechButton(button,'playing');
      status(`${voiceTitle(speechConfig.voice)} 正在朗读 · 第 ${index+1} / ${chunks.length} 段`);
      // Only prefetch one segment. Keep a failure until that segment is needed.
      if (!playback.next && index+1 < chunks.length) {
        playback.next = requestSpeechChunk(playback,chunks[index+1]).catch(error => error);
      }
    } catch (error) {
      if (speechPlayback !== playback || playback.state === 'paused') return;
      if (error.name === 'NotAllowedError' && playback.audio) pauseSpeech(playback);
      else resetSpeech();
      status(speechError(error,playback),true);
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
    const chunks = splitSpeechText(toSpeechText(text));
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
      const detail = voice.style ? '按风格朗读，声线可能变化。' : voice.speaker ? '使用预置音色。' : '沿用原站提示词，声线可能变化。';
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
        <span class="voice-source" hidden>${voice.style ? '风格朗读' : '预置音色'}</span>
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
      notice('已移除浏览器中的样音，家常和爽朗改用风格朗读。');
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
  return {speak,setSpeechButton,resetSpeech};
}

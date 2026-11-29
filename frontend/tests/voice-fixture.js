// Test-only provider doubles. Never included in the shipped frontend.
const scenario = new URLSearchParams(location.search).get('scenario') || 'guide';
let status = 'Fixture ready';
function report(value) {
  status = value;
  const output = document.getElementById('fixture-status');
  if (output) output.textContent = value;
}
document.addEventListener('DOMContentLoaded', () => {
  const output = document.createElement('output');
  output.id = 'fixture-status'; output.setAttribute('aria-label', 'Voice test status');
  output.textContent = status; document.body.append(output);
});
class FixtureRecognition {
  timers = [];
  active = false;
  start() {
    this.active = true;
    if (scenario === 'denied') {
      queueMicrotask(() => { this.onerror?.({error:'not-allowed'}); this.onend?.(); });
      return;
    }
    queueMicrotask(() => this.onstart?.());
    if (scenario === 'empty') return;
    this.timers.push(setTimeout(() => {
      if (!this.active) return;
      this.onspeechstart?.();
      const result = [{transcript:'Please check my audio device'}]; result.isFinal = false;
      this.onresult?.({results:[result]});
      report('Speech detected; silence timer reset');
    }, 400));
    this.timers.push(setTimeout(() => {
      if (!this.active) return;
      const result = [{transcript:'Please check my audio device'}]; result.isFinal = true;
      this.onresult?.({results:[result]}); this.onspeechend?.();
      report('Speech ended; waiting for 3 seconds of silence');
    }, scenario === 'long' ? 5000 : 1000));
  }
  stop() { this.active = false; this.timers.forEach(clearTimeout); report('Microphone stopped after silence'); this.onend?.(); }
  abort() { this.active = false; this.timers.forEach(clearTimeout); report('Recording cancelled'); }
}
window.SpeechRecognition = FixtureRecognition;
window.webkitSpeechRecognition = undefined;
if (scenario === 'unsupported' || scenario === 'native') window.SpeechRecognition = undefined;
// Audio playback is simulated without a live provider call or microphone access.
window.AudioContext = class {
  state = 'running'; destination = {};
  resume() { return Promise.resolve(); }
  close() { return Promise.resolve(); }
  decodeAudioData() { return Promise.resolve({}); }
  createBufferSource() {
    return {connect(){},disconnect(){},start(){report('Sarvam audio playback started');this.timer=setTimeout(()=>this.onended?.(),1000);},stop(){clearTimeout(this.timer);this.onended?.();}};
  }
};

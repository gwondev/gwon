// 말하기와 듣기. 브라우저가 지원할 때만 쓴다.
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = Boolean(Recognition);
export const canSpeak = "speechSynthesis" in window;

export function speak(text) {
  if (!canSpeak) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "ko-KR";
  u.rate = 1.05;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-").startsWith("ko"));
  if (voice) u.voice = voice;
  speechSynthesis.speak(u);
}

export const hush = () => canSpeak && speechSynthesis.cancel();

/** 말을 받아 적는다. 돌려준 것의 stop() 은 마무리하고, abort() 는 버린다. */
export function listen({ onText, onError, onEnd }) {
  hush();
  const r = new Recognition();
  r.lang = "ko-KR";
  r.interimResults = true;
  r.onresult = (e) => onText([...e.results].map((x) => x[0].transcript).join(""));
  r.onerror = (e) => {
    if (e.error === "not-allowed") onError("마이크를 쓸 수 없어요. 브라우저에서 마이크를 허용하거나 글로 적어 주세요.");
    else if (e.error !== "aborted" && e.error !== "no-speech") onError("목소리를 알아듣지 못했어요. 글로 적어 주세요.");
  };
  r.onend = onEnd;
  r.start();
  return r;
}

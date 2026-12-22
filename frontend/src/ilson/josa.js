// 앞말의 받침에 맞춰 조사를 고른다. josa("경위서", "을") → "경위서를"
const PAIRS = { 을: "를", 과: "와", 은: "는", 이: "가", 으로: "로" };

export function josa(word, withFinal) {
  const last = word.trim().at(-1) || "";
  const code = last.charCodeAt(0) - 0xac00;
  let final = code >= 0 && code <= 11171 ? code % 28 : 0;
  if (/\d/.test(last)) final = { "0": 21, 1: 8, 3: 16, 6: 1, 7: 8, 8: 8 }[last] || 0;
  const open = !final || (withFinal === "으로" && final === 8);
  return word + (open ? PAIRS[withFinal] : withFinal);
}

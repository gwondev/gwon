// AI 로 보내기 전에 기기에서 가리는 정보.
const RESIDENT = /\d{6}\s*[-–]\s*[1-8]\d{6}|(?<!\d)\d{6}[1-8]\d{6}(?!\d)/g;

export const maskPrivate = (s) => s.replace(RESIDENT, "[주민등록번호 가림]");
export const hasPrivate = (s) => new RegExp(RESIDENT.source).test(s);

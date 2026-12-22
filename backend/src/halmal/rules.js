// 「할말」 규정집.
// 모델이 기억으로 법을 말하지 않도록, 근거는 전부 여기서만 꺼내 쓴다.
// 문구는 요약이고 원문 링크(url)를 화면에 같이 보여 준다.

const LAW = "https://www.law.go.kr/법령/";
const STANDARD = {
  source: "소비자분쟁해결기준(공정거래위원회 고시) 별표 2",
  url: "https://www.law.go.kr/행정규칙/소비자분쟁해결기준",
};

export const SITUATIONS = {
  fitness: "헬스·필라테스·요가 등 회원권 중도해지",
  online: "온라인 구매 반품·청약철회",
  lodging: "숙소 예약 취소",
  parcel: "택배 파손·분실",
  defect: "산 물건의 고장·불량",
  academy: "학원·교습소 수강료",
  used: "개인 간 중고거래",
  other: "그 밖의 상황",
};

export const RULES = [
  // ── 회원권 ──
  {
    id: "fitness-cancel",
    situations: ["fitness"],
    title: "회원권은 계약기간 중 언제든 해지할 수 있다",
    body: "1개월 이상 이어지는 계속거래는 소비자가 계약기간 중 언제든지 해지할 수 있다. '환불 불가'라고 적힌 약관이 있어도 해지 자체를 막지 못한다. 다만 다른 법률이나 대통령령이 따로 정한 예외가 있다.",
    source: "방문판매 등에 관한 법률 제31조",
    url: `${LAW}방문판매등에관한법률/제31조`,
  },
  {
    id: "fitness-refund",
    situations: ["fitness"],
    title: "회원권 환급액 = 낸 돈 − 이용한 날만큼 − 총액의 10%",
    body: "소비자 사정으로 그만둘 때: 시작 전이면 총 계약대금의 10%만, 시작 후면 취소일까지 이용일수에 해당하는 금액과 총 계약대금의 10%를 빼고 돌려받는다. 사업자 잘못(폐업·시설 폐쇄 등)이면 이용일수만큼만 빼고, 총 계약대금의 10%를 더 받는다. 기간제 회원권 기준이고, 횟수제 이용권은 계산 방식이 다를 수 있다.",
    source: `${STANDARD.source} 체육시설업`,
    url: STANDARD.url,
  },
  {
    id: "fitness-listprice",
    situations: ["fitness"],
    title: "이용료는 실제로 낸 금액으로 계산하는 것이 원칙",
    body: "업체가 '할인 전 정상가'로 이용료를 계산해 환급액을 줄이는 경우가 많다. 원칙은 실제 납부한 금액을 날짜로 나누어 계산하는 것이다. 정상가로 계산한다는 별도 약정이 계약서에 있으면 따져 볼 여지가 생기므로 계약서를 확인한다.",
    source: "소비자24 계속거래 질의답변(공정거래위원회)",
    url: "https://consumer.go.kr/user/bbs/consumer/380/940/bbsDataView/2902.do",
  },

  // ── 온라인 구매 ──
  {
    id: "online-7days",
    situations: ["online"],
    title: "온라인으로 산 물건은 받은 날부터 7일 안에 이유 없이 반품할 수 있다",
    body: "단순 변심도 된다. 판매자가 '교환·환불 불가'라고 써 두어도 이보다 소비자에게 불리한 약정은 효력이 없다.",
    source: "전자상거래법 제17조 제1항, 제35조",
    url: `${LAW}전자상거래등에서의소비자보호에관한법률/제17조`,
  },
  {
    id: "online-exceptions",
    situations: ["online"],
    title: "반품이 안 되는 경우",
    body: "소비자 잘못으로 물건이 없어지거나 망가진 경우, 사용해서 가치가 크게 떨어진 경우, 시간이 지나 다시 팔기 어려운 경우, 복제 가능한 물건의 포장을 뜯은 경우 등은 거절될 수 있다. 내용물을 확인하려고 포장을 뜯은 것은 거절 사유가 아니다.",
    source: "전자상거래법 제17조 제2항",
    url: `${LAW}전자상거래등에서의소비자보호에관한법률/제17조`,
  },
  {
    id: "online-different",
    situations: ["online"],
    title: "광고나 계약과 다르면 받은 날부터 3개월, 안 날부터 30일",
    body: "물건이 표시·광고 내용과 다르거나 계약과 다르게 왔다면 받은 날부터 3개월 이내, 그 사실을 안 날(알 수 있었던 날)부터 30일 이내에 청약철회할 수 있다. 이때 반품 배송비는 판매자가 낸다.",
    source: "전자상거래법 제17조 제3항, 제18조 제10항",
    url: `${LAW}전자상거래등에서의소비자보호에관한법률/제18조`,
  },
  {
    id: "online-refund-3days",
    situations: ["online"],
    title: "판매자는 물건을 돌려받은 날부터 3영업일 안에 환급해야 한다",
    body: "늦으면 지연배상금이 붙는다. 단순 변심이면 반품 배송비는 소비자가 내지만, 판매자가 위약금이나 손해배상을 따로 요구할 수는 없다.",
    source: "전자상거래법 제18조 제2항·제9항",
    url: `${LAW}전자상거래등에서의소비자보호에관한법률/제18조`,
  },

  // ── 숙소 ──
  {
    id: "lodging-24h",
    situations: ["lodging"],
    title: "예약한 지 24시간이 안 됐으면 위약금 없이 취소할 수 있다",
    body: "계약하고 24시간 이내에 취소하면 위약금이 없다. 24시간 안에 숙박일이 오는 예약은 숙박일 0시 전까지만 해당한다.",
    source: "소비자분쟁해결기준 개정 안내(공정거래위원회, 2024년 12월)",
    url: "https://www.korea.kr/multi/visualNewsView.do?newsId=148938092",
  },
  {
    id: "lodging-disaster",
    situations: ["lodging"],
    title: "천재지변으로 숙소를 쓸 수 없으면 당일이라도 위약금 없이 취소할 수 있다",
    body: "태풍·폭설 같은 천재지변으로 숙소 이용이 불가능한 경우다. 숙소까지 가는 길에 재해가 난 경우도 포함한다고 안내하고 있다. 해당하는지 다툼이 있으면 1372에 확인한다.",
    source: "소비자분쟁해결기준 개정 안내(공정거래위원회)",
    url: "https://www.korea.kr/news/policyNewsView.do?newsId=148956738",
  },
  {
    id: "lodging-business",
    situations: ["lodging"],
    title: "업체가 예약을 취소했다면 공제가 아니라 환급과 배상을 요구한다",
    body: "소비자 사정 공제표는 적용되지 않는다. 낸 돈을 돌려받고, 취소 시기에 따른 배상을 요구할 수 있다. 배상액은 시기에 따라 다르므로 금액은 1372 상담으로 확인한다.",
    source: `${STANDARD.source} 숙박업`,
    url: STANDARD.url,
  },
  {
    id: "lodging-table",
    situations: ["lodging"],
    title: "소비자 사정으로 취소하면 시기와 요일에 따라 공제율이 정해져 있다",
    body: "성수기 주중: 10일 전까지 전액, 7일 전 10%, 5일 전 30%, 3일 전 50%, 그 뒤 80% 공제. 성수기 주말: 10일 전까지 전액, 7일 전 20%, 5일 전 40%, 3일 전 60%, 그 뒤 90% 공제. 비수기 주중: 2일 전까지 전액, 1일 전 10%, 당일 20% 공제. 비수기 주말: 2일 전까지 전액, 1일 전 20%, 당일 30% 공제. 주말은 금·토 숙박과 공휴일 전날 숙박이다.",
    source: `${STANDARD.source} 숙박업`,
    url: STANDARD.url,
  },
  {
    id: "lodging-terms",
    situations: ["lodging"],
    title: "예약할 때 동의한 취소 규정이 먼저 적용될 수 있다",
    body: "소비자분쟁해결기준은 권고 기준이다. 업체가 예약 전에 더 불리한 취소 규정을 분명히 알렸다면 다툼이 생길 수 있다. 성수기인지 여부도 업체가 약관에 적은 기간을 먼저 보고, 없으면 7월 15일~8월 24일, 12월 20일~2월 20일로 본다.",
    source: `${STANDARD.source} 숙박업 비고`,
    url: STANDARD.url,
  },

  // ── 택배 ──
  {
    id: "parcel-14days",
    situations: ["parcel"],
    title: "파손·일부 분실은 받은 날부터 14일 안에 택배사에 알려야 한다",
    body: "14일이 지나도록 알리지 않으면 택배사의 배상 책임이 사라진다. 사진과 함께 문자·앱·메일처럼 기록이 남는 방법으로 알리는 것이 좋다.",
    source: "택배 표준약관(공정거래위원회)",
    url: "https://www.ftc.go.kr/www/cop/bbs/selectBoardList.do?key=201&bbsId=BBSMSTR_000000002320",
  },
  {
    id: "parcel-limit",
    situations: ["parcel"],
    title: "운송장에 물건값을 안 적었다면 배상 한도는 50만 원",
    body: "운송장에 가액을 적지 않은 경우 손해배상 한도는 50만 원이다. 물건값을 보여 주는 구매내역이 있어야 실제 손해액을 인정받기 쉽다. 손해를 입증하는 서류를 내면 30일 안에 우선 배상하도록 정하고 있다. 할증요금을 냈으면 그 구간의 최고가액까지, 택배사의 고의나 중대한 과실이면 한도 없이 요구할 수 있다.",
    source: "택배 표준약관(공정거래위원회)",
    url: "https://www.ftc.go.kr/www/cop/bbs/selectBoardList.do?key=201&bbsId=BBSMSTR_000000002320",
  },

  // ── 고장·불량 ──
  {
    id: "defect-stages",
    situations: ["defect"],
    title: "고장은 산 지 며칠 됐는지에 따라 요구할 수 있는 것이 다르다",
    body: "정상 사용 중 생긴 성능·기능 하자로 중요한 수리가 필요하면, 산 날부터 10일 이내는 교환 또는 환급, 1개월 이내는 교환 또는 무상수리, 품질보증기간 이내는 무상수리다. 품목마다 기준이 다를 수 있다.",
    source: `${STANDARD.source}(품목별)`,
    url: STANDARD.url,
  },
  {
    id: "defect-repeat",
    situations: ["defect"],
    title: "같은 고장이 두 번 수리 후 또 나면 교환·환급을 요구할 수 있다",
    body: "품질보증기간 안에 같은 하자로 2회까지 수리했는데 다시 고장 나거나, 여러 부위 하자로 4회까지 수리했는데 또 고장 나면 '수리 불가능'으로 보고 교환 또는 구입가 환급 대상이 된다.",
    source: "소비자분쟁해결기준",
    url: STANDARD.url,
  },

  // ── 학원 ──
  {
    id: "academy-refund",
    situations: ["academy"],
    title: "학원은 중간에 그만둬도 정해진 기준대로 돌려줘야 한다",
    body: "본인이 그만두는 경우에도 반환기준이 법령에 정해져 있고, 반환 사유가 생긴 날부터 5일 안에 돌려줘야 한다. 비율은 총 교습시간 중 지난 시간에 따라 달라진다. 시행령이 2026년 10월에 개정되어, 금액은 현행 별표 4를 직접 확인하고 말해야 한다.",
    source: "학원법 시행령 제18조 제3항, 별표 4",
    url: `${LAW}학원의설립ㆍ운영및과외교습에관한법률시행령/제18조`,
  },

  // ── 중고거래 ──
  {
    id: "used-private",
    situations: ["used"],
    title: "개인끼리의 중고거래에는 '7일 이내 반품' 규정이 적용되지 않는다",
    body: "전자상거래법의 청약철회는 판매업자에게 산 경우의 규정이다. 개인 간 거래는 민법에 따라 판단하고, 단순 변심으로는 반품을 요구하기 어렵다.",
    source: "전자상거래법 제2조·제17조",
    url: `${LAW}전자상거래등에서의소비자보호에관한법률/제2조`,
  },
  {
    id: "used-hidden-defect",
    situations: ["used"],
    title: "살 때 몰랐던 하자가 있으면 안 날부터 6개월 안에 책임을 물을 수 있다",
    body: "하자 때문에 목적대로 쓸 수 없으면 계약 해제, 그렇지 않으면 손해배상을 요구할 수 있다. 판매자가 미리 알린 하자나, 조금만 살피면 알 수 있었던 하자는 어렵다.",
    source: "민법 제580조, 제582조",
    url: `${LAW}민법/제580조`,
  },
  {
    id: "used-fraud",
    situations: ["used"],
    title: "돈만 받고 연락이 끊겼다면 환불 요청보다 신고가 먼저다",
    body: "대화·계좌·송금 내역을 저장하고 경찰청 사이버범죄 신고시스템(ECRM)이나 가까운 경찰서에 신고한다.",
    source: "경찰청 사이버범죄 신고시스템",
    url: "https://ecrm.police.go.kr",
  },

  // ── 공통: 결제·절차 ──
  {
    id: "card-installment",
    situations: ["fitness", "academy", "online", "other"],
    title: "카드 할부로 냈다면 남은 할부금 지급을 거절할 수 있는 경우가 있다",
    body: "20만 원 이상을 2개월 이상에 걸쳐 3회 이상 나누어 내는 할부로 결제했고, 업체 폐업처럼 서비스를 받지 못하게 된 경우 카드사에 서면으로 알리고 아직 내지 않은 할부금의 지급을 거절할 수 있다(할부항변권). 일시불이거나 이미 낸 할부금은 해당하지 않는다. 해당하는지는 카드사에 확인한다.",
    source: "할부거래에 관한 법률 제16조",
    url: `${LAW}할부거래에관한법률/제16조`,
  },
  {
    id: "path-1372",
    situations: ["fitness", "online", "lodging", "parcel", "defect", "academy", "other"],
    title: "업체가 거절하면 1372 상담 → 한국소비자원 피해구제 → 분쟁조정 순서",
    body: "국번 없이 1372(소비자상담센터)나 소비자24에서 상담을 받고, 해결이 안 되면 한국소비자원에 피해구제를 신청한다. 대화 내용, 계약서, 결제내역을 모아 둔다. 사업자와의 거래에만 해당한다.",
    source: "소비자기본법 제55조, 소비자24",
    url: "https://www.consumer.go.kr",
  },
];

const byId = new Map(RULES.map((r) => [r.id, r]));

export function findRules(situation) {
  return RULES.filter((r) => r.situations.includes(situation));
}

export function getRule(id) {
  return byId.get(id) || null;
}

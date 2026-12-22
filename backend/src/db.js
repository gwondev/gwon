// 하루 이용 횟수를 메모리에 센다. 배포본은 이 자리에서 MySQL 을 쓴다.
const counts = new Map();

export default {
  async query(sql, [key, day]) {
    const id = `${day}:${key}`;
    if (sql.trimStart().startsWith("INSERT")) counts.set(id, (counts.get(id) || 0) + 1);
    return [[{ count: counts.get(id) || 0 }]];
  },
};

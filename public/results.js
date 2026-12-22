import { isSuccessful } from './match.js';
// 미완주·탈락부터, 높은 순위는 마지막에 공개합니다.
export function resultOrder(results) {
  return [...results].sort((a, b) => {
    if (isSuccessful(a) !== isSuccessful(b)) return isSuccessful(a) ? -1 : 1;
    return (a.rank ?? Infinity) - (b.rank ?? Infinity) || 0;
  }).reverse();
}

export function revealDelay(index, total) {
  return 450 + index * (total > 12 ? 180 : 300) + Math.max(0, index - Math.max(0, total - 3) + 1) * 350;
}

export function revealedCount(total, elapsed) {
  let count = 0;
  while (count < total && elapsed >= revealDelay(count, total)) count++;
  return count;
}

// 참가 인원은 미완주·중도 퇴장자를 포함합니다. 모든 라운드에 같은 배점을 적용합니다.
// 여러 명이 함께 차지한 순위(shared)는 그 순위들의 점수를 똑같이 나눕니다. 생존 한 판이 승부를 다 정하지 않게 합니다.
export function roundPoints(result, participants, shared = 1) {
  if (result.status === 'dnf' || result.rank == null) return 0;
  let total = 0;
  for (let rank = result.rank; rank < result.rank + shared; rank++) {
    total += Math.max(1, participants - rank + 1) + Math.round(participants * ([0.3, 0.15, 0.1][rank - 1] || 0));
  }
  return Math.round(total / shared);
}

// 레이스의 같은 시각 도착은 드물어 기존처럼 각자 그 순위 점수를 받습니다.
export const sharedRank = (result, results) => ['survived', 'eliminated'].includes(result.status) ? results.filter(row => row.rank === result.rank).length : 1;

// 동점은 공동 순위입니다.
export function addRoundScores(previous, results) {
  const scores = new Map(previous.map((row) => [row.id, { ...row }]));
  for (const result of results) {
    const points = roundPoints(result, results.length, sharedRank(result, results));
    const row = scores.get(result.id) || { id: result.id, name: result.name, character: result.character, color: result.color, team: result.team, score: 0, completed: 0, wins: 0 };
    row.character = result.character; row.color = result.color;
    row.score += points;
    row.completed += Number(isSuccessful(result));
    row.wins += Number(isSuccessful(result) && result.rank === 1);
    scores.set(row.id, row);
  }
  const ordered = [...scores.values()].sort((a, b) => b.score - a.score);
  ordered.forEach((row, i) => { row.rank = i && ordered[i - 1].score === row.score ? ordered[i - 1].rank : i + 1; });
  return ordered;
}

export const AWARDS = {
  push: { icon: '🥊', name: '밀치기왕', detail: value => `${value}번 밀쳤어요` },
  tumbler: { icon: '💪', name: '오뚝이상', detail: value => `${value}번 떨어지고도 완주` },
  comeback: { icon: '🚀', name: '역전상', detail: value => `${value}계단 역전` },
};

// 달리는 중에 가장 뒤처졌던 순위를 기억해 역전상을 계산합니다. finished는 이미 완주한 인원입니다.
export function trackWorstRanks(racers, finished) {
  [...racers].sort((a, b) => (b.progress || 0) - (a.progress || 0)).forEach((racer, i) => { racer.worstRank = Math.max(racer.worstRank || 0, finished + i + 1); });
}

// 순위와 별개로 한 판에 상을 최대 세 개 줍니다. 기록이 같으면 순위가 낮은 참가자가 받습니다.
export function roundAwards(players, results) {
  const racers = new Map(players.filter(p => !p.withdrawn).map(p => [p.id, p.racer]));
  const rows = results.filter(row => racers.has(row.id));
  const pick = (id, minimum, measure) => {
    let best = null;
    for (const row of rows) {
      const value = measure(racers.get(row.id), row);
      if (value >= minimum && (!best || value >= best.value)) best = { id, playerId: row.id, name: row.name, value };
    }
    return best;
  };
  return [
    pick('push', 2, racer => racer.hits),
    pick('tumbler', 2, (racer, row) => row.status === 'finished' ? racer.fallCount : 0),
    pick('comeback', 3, (racer, row) => row.status === 'finished' ? (racer.worstRank || 0) - row.rank : 0),
  ].filter(Boolean);
}

export function seriesTeamStandings(scores) {
  const teams = new Map();
  for (const row of scores) {
    if (!Number.isInteger(row.team) || row.team < 0) continue;
    const team = teams.get(row.team) || { team: row.team, score: 0, mvps: [] };
    team.score += row.score;
    if (!team.mvps.length || row.score > team.mvps[0].score) team.mvps = [row];
    else if (row.score === team.mvps[0].score) team.mvps.push(row);
    teams.set(row.team, team);
  }
  const ordered = [...teams.values()].sort((a, b) => b.score - a.score || a.team - b.team);
  ordered.forEach((row, i) => { row.rank = i && ordered[i - 1].score === row.score ? ordered[i - 1].rank : i + 1; });
  return ordered;
}

export function eliminationTeamStandings(players, history, winnerId, round) {
  const teams = new Map(), members = new Map(history.map(p => [p.id, p]));
  for (const p of players) if (!members.has(p.id)) members.set(p.id, p);
  const alive = new Set(players.filter(p => !p.eliminated && !p.withdrawn).map(p => p.id));
  for (const p of members.values()) {
    if (!Number.isInteger(p.team) || p.team < 0) continue;
    const team = teams.get(p.team) || { team: p.team, alive: 0, total: 0, bestRound: 0, winner: false };
    team.alive += Number(alive.has(p.id));
    team.total++;
    team.bestRound = Math.max(team.bestRound, p.eliminationRound ?? round);
    team.winner ||= p.id === winnerId || p.status === 'winner';
    teams.set(p.team, team);
  }
  return [...teams.values()].sort((a, b) => Number(b.winner) - Number(a.winner) || b.bestRound - a.bestRound || a.team - b.team);
}

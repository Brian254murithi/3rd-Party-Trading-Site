export function decisionForMode({ stats, signals, config }) {
  const threshold = Number(config.threshold ?? 0.6) * 100;
  const mode = config.marketMode || 'risefall';
  const stake = Number(config.stake) || 1;

  if (mode === 'risefall') {
    if (signals.signal.up >= threshold) return { contract_type: 'CALL', prediction: 'rise', stake };
    if (signals.signal.down >= threshold) return { contract_type: 'PUT', prediction: 'fall', stake };
    return null;
  }
  if (mode === 'overunder') {
    const over = stats.digitPct.slice(Math.round(config.overBarrier) + 1).reduce((a, b) => a + b, 0);
    const under = stats.digitPct.slice(0, Math.round(config.underBarrier)).reduce((a, b) => a + b, 0);
    if (over >= threshold && over >= under) return { contract_type: 'DIGITOVER', barrier: Math.round(config.overBarrier), prediction: String(Math.round(config.overBarrier)), stake };
    if (under >= threshold) return { contract_type: 'DIGITUNDER', barrier: Math.round(config.underBarrier), prediction: String(Math.round(config.underBarrier)), stake };
    return null;
  }
  if (mode === 'matchesdiffers') {
    const digit = Math.round(config.matchDigit);
    const match = stats.digitPct[digit] || 0;
    const differs = 1 - match;
    if (differs >= threshold && differs >= match) return { contract_type: 'DIGITDIFF', barrier: digit, prediction: String(digit), stake };
    if (match >= threshold) return { contract_type: 'DIGITMATCH', barrier: digit, prediction: String(digit), stake };
    return null;
  }
  if (mode === 'evenodd') {
    const even = stats.evenRatio;
    if (even >= threshold && even >= 1 - even) return { contract_type: 'DIGITEVEN', prediction: 'even', stake };
    if (1 - even >= threshold) return { contract_type: 'DIGITODD', prediction: 'odd', stake };
    return null;
  }
  if (mode === 'accumulators') {
    return { contract_type: 'ACCU', stake, multiplier: config.growthRate || 0.03 };
  }
  if (mode === 'best') {
    const best = signals.best;
    if (!best || best.edge < threshold) return null;
    return { contract_type: best.type, barrier: best.barrier ?? undefined, prediction: best.barrier != null ? String(best.barrier) : best.type === 'CALL' ? 'rise' : best.type === 'PUT' ? 'fall' : 'even', stake };
  }
  return null;
}

export function overUnderProbability(stats, barrier, kind) {
  if (kind === 'over') return stats.digitPct.slice(barrier + 1).reduce((a, b) => a + b, 0);
  return stats.digitPct.slice(0, barrier).reduce((a, b) => a + b, 0);
}

export function bestOverUnder(stats) {
  let best = { type: 'DIGITOVER', barrier: 2, prob: 0 };
  for (let b = 0; b <= 8; b += 1) {
    const p = overUnderProbability(stats, b, 'over');
    if (p > best.prob) best = { type: 'DIGITOVER', barrier: b, prob: p };
  }
  for (let b = 1; b <= 9; b += 1) {
    const p = overUnderProbability(stats, b, 'under');
    if (p > best.prob) best = { type: 'DIGITUNDER', barrier: b, prob: p };
  }
  return best;
}

export function parseStrategyText(text) {
  const lower = String(text || '').toLowerCase();
  const result = {
    primary: null,
    recovery: null,
    stake: 1,
    martingale: 1,
    marketMode: 'overunder',
    name: 'Copilot strategy',
  };
  const over = lower.match(/over\s*(\d)/g);
  const under = lower.match(/under\s*(\d)/g);
  const match = lower.match(/(?:match|matches)\s*(\d)/);
  const differ = lower.match(/(?:differ|differs)\s*(\d)/);
  if (over?.length) {
    result.marketMode = 'overunder';
    result.primary = { type: 'DIGITOVER', barrier: Number(over[0].replace(/\D/g, '')) };
    if (over[1]) result.recovery = { type: 'DIGITOVER', barrier: Number(over[1].replace(/\D/g, '')) };
  } else if (under?.length) {
    result.marketMode = 'overunder';
    result.primary = { type: 'DIGITUNDER', barrier: Number(under[0].replace(/\D/g, '')) };
    if (under[1]) result.recovery = { type: 'DIGITUNDER', barrier: Number(under[1].replace(/\D/g, '')) };
  } else if (match) {
    result.marketMode = 'matchesdiffers';
    result.primary = { type: 'DIGITMATCH', barrier: Number(match[1]) };
  } else if (differ) {
    result.marketMode = 'matchesdiffers';
    result.primary = { type: 'DIGITDIFF', barrier: Number(differ[1]) };
  } else if (lower.includes('even')) {
    result.marketMode = 'evenodd';
    result.primary = { type: 'DIGITEVEN', barrier: null };
  } else if (lower.includes('odd')) {
    result.marketMode = 'evenodd';
    result.primary = { type: 'DIGITODD', barrier: null };
  } else if (lower.includes('fall')) {
    result.marketMode = 'risefall';
    result.primary = { type: 'PUT', barrier: null };
  } else if (lower.includes('rise')) {
    result.marketMode = 'risefall';
    result.primary = { type: 'CALL', barrier: null };
  }
  const stake = lower.match(/(?:stake|amount)\s*(?:of|is|=)?\s*\$?(\d+(?:\.\d+)?)/);
  if (stake) result.stake = Math.max(0.35, Number(stake[1]));
  const mart = lower.match(/martingale\s*(?:of|is|=)?\s*(\d+(?:\.\d+)?)/);
  if (mart) result.martingale = Math.max(1, Number(mart[1]));
  if (over?.length && result.recovery) result.name = `Over ${result.primary.barrier} / recovery Over ${result.recovery.barrier}`;
  else if (result.primary) result.name = `${result.primary.type.replace('DIGIT', 'Digit ')} ${result.primary.barrier ?? ''}`.trim();
  return result;
}

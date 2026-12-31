import { LEVELS, MINIGAMES, VASEBREAKERS, IZOMBIES, MECHANISM_ANSWERS, waveThreat, effectiveWaveCaps } from '../src/data/levels';
import { PLANT_BY_ID } from '../src/data/plants';
import { ZOMBIE_BY_ID } from '../src/data/zombies';
const bad: string[] = [];
for (const l of LEVELS) {
  if (l.cards.length < l.slots) bad.push(`L${l.id} cards ${l.cards.length} < slots ${l.slots}`);
  if (new Set(l.cards).size !== l.cards.length) bad.push(`L${l.id} duplicate cards`);
  if (l.slots < 1) bad.push(`L${l.id} slots ${l.slots}`);
  for (const c of l.cards) if (!PLANT_BY_ID[c]) bad.push(`L${l.id} bad card ${c}`);
  for (const f of l.forced) if (!l.cards.includes(f)) bad.push(`L${l.id} forced ${f} not in cards`);
  for (const r of l.recommended) if (!l.cards.includes(r)) bad.push(`L${l.id} rec ${r} not in cards`);
  if (l.recommended.length !== l.slots) bad.push(`L${l.id} rec len ${l.recommended.length} != slots ${l.slots}`);
  for (const f of l.forced) if (!l.recommended.includes(f)) bad.push(`L${l.id} forced ${f} not in rec`);
  if (!l.waves.length) bad.push(`L${l.id} no waves`);
  const c2 = effectiveWaveCaps(l.id);
  const nW = l.waves.length;
  l.waves.forEach((w, i) => {
    const t = waveThreat(w);
    const ramp = 0.6 + 0.4 * (nW <= 1 ? 1 : i / (nW - 1));
    const cap = w.huge ? c2.huge : Math.max(2, Math.round(c2.normal * ramp));
    // trimWaveToBudget 的后置条件：要么总威胁不超上限，要么每组都只剩 1 只（单只高威胁无法再削）
    if (t > cap + 1e-6 && !w.spawns.every((g) => g.count === 1)) bad.push(`L${l.id} w${i + 1} threat ${t.toFixed(1)} > cap ${cap.toFixed(1)}`);
    for (const s of w.spawns) {
      if (!ZOMBIE_BY_ID[s.type]) bad.push(`L${l.id} bad zombie ${s.type}`);
      if (s.count <= 0) bad.push(`L${l.id} empty spawn ${s.type}`);
      if (s.row !== undefined && !(typeof s.row === 'number' ? s.row >= 0 && s.row < 6 : ['random', 'pool', 'land'].includes(s.row))) bad.push(`L${l.id} bad spawn row ${s.row}`);
    }
  });
  for (const z of l.introZombies) {
    if (!ZOMBIE_BY_ID[z]) bad.push(`L${l.id} intro ${z}`);
  }
  if (l.tutorial) for (const t of l.tutorial) if (!t.zh || !t.en) bad.push(`L${l.id} tutorial empty`);
  // 机制答案位检查
  const pool = new Set(l.cards);
  const zs = new Set<string>([...l.introZombies, ...l.waves.flatMap((w) => w.spawns.map((s) => s.type))]);
  for (const z of zs) {
    const ans = MECHANISM_ANSWERS[z];
    if (ans && !ans.some((a) => pool.has(a))) bad.push(`L${l.id} zombie ${z} has no answer in cards`);
  }
}
for (const m of MINIGAMES) {
  const l = m.level;
  if (!m.rule || !m.ruleEn || !m.descEn) bad.push(`mini ${m.id} missing text`);
  if (l.recommended.length !== l.slots) bad.push(`mini ${m.id} rec ${l.recommended.length} != slots ${l.slots}`);
  if (l.cards.length < l.slots) bad.push(`mini ${m.id} cards ${l.cards.length} < slots ${l.slots}`);
}
for (const v of VASEBREAKERS) {
  if (v.contents.length < v.vases.length) bad.push(`vase ${v.id} contents ${v.contents.length} < vases ${v.vases.length}`);
  for (const c of v.contents) { const d = c.kind === 'plant' ? PLANT_BY_ID[c.type] : ZOMBIE_BY_ID[c.type]; if (!d) bad.push(`vase ${v.id} bad content ${c.type}`); }
  for (const [r, c] of v.vases) if (r < 0 || r > 4 || c < 0 || c > 8) bad.push(`vase ${v.id} out of bounds ${r},${c}`);
}
for (const z of IZOMBIES) {
  for (const p of z.plants) if (!PLANT_BY_ID[p.type]) bad.push(`iz ${z.id} plant ${p.type}`);
  for (const c of z.zombies) if (!ZOMBIE_BY_ID[c.type] || c.count <= 0 || c.cost <= 0 || c.cooldown <= 0) bad.push(`iz ${z.id} zombie ${c.type}`);
  if (z.brains !== 5) bad.push(`iz ${z.id} brains ${z.brains}`);
}
console.log('levels', LEVELS.length, 'issues', bad.length);
console.log(bad.slice(0, 30).join('\n'));
const l1 = LEVELS[0];
console.log('L1', JSON.stringify({ startSun: l1.startSun, slots: l1.slots, cards: l1.cards, forced: l1.forced, rec: l1.recommended, tutorial: l1.tutorial?.length, waves: l1.waves.length, delay: l1.waves[0].delay }));
console.log('waves delay range', Math.min(...LEVELS.map(l=>l.waves[0].delay)), Math.max(...LEVELS.map(l=>l.waves[0].delay)));
if (bad.length) process.exit(1);

import type { PlantDef } from '../engine/types';

/**
 * 植物配置表（34 种）。
 * 数值单位：时间=秒，距离=逻辑像素，伤害=生命值点数。所有数值非负。
 * 冷知识：先手冷却 initialCooldown 必须 ≤ cooldown，由 tests/unit/data.test.ts 校验。
 */
export const PLANTS: PlantDef[] = [
  {
    id: 'peashooter', name: '豌豆射手', nameEn: 'Peashooter',
    desc: '基础直线火力，发射豌豆。', descEn: 'Basic straight shooter. Fires peas down its lane.',
    category: 'shooter', cost: 100, cooldown: 7.5, initialCooldown: 0, health: 300,
    damage: 20, interval: 1.4, firstDelay: 0.6, projectile: 'pea', projSpeed: 560, shots: 1, tint: '#5cae43',
  },
  {
    id: 'sunflower', name: '向日葵', nameEn: 'Sunflower',
    desc: '定期产出 25 阳光，是经济核心。', descEn: 'Produces 25 sun at regular intervals. The backbone of your economy.',
    category: 'producer', cost: 50, cooldown: 7.5, initialCooldown: 0, health: 300,
    sun: 25, initialSunDelay: 6, sunInterval: 22, tint: '#f6c62f',
  },
  {
    id: 'cherrybomb', name: '樱桃炸弹', nameEn: 'Cherry Bomb',
    desc: '短暂延迟后引爆 3×3 范围，造成 1800 伤害。', descEn: 'Short fuse, then explodes in a 3x3 area for 1800 damage.',
    category: 'instant', cost: 150, cooldown: 35, initialCooldown: 8, health: 300,
    fuse: 1.0, blastRadius: 150, damage: 1800, oneShot: true, tint: '#d83b3b',
  },
  {
    id: 'wallnut', name: '坚果墙', nameEn: 'Wall-nut',
    desc: '厚实的 4000 生命屏障，阻挡并拖延僵尸。', descEn: 'A tough 4000 HP blocker that stalls zombies.',
    category: 'defense', cost: 50, cooldown: 20, initialCooldown: 8, health: 4000, tint: '#b98546',
  },
  {
    id: 'potatomine', name: '土豆雷', nameEn: 'Potato Mine',
    desc: '需要 12 秒准备；准备完成后触发爆炸。', descEn: 'Takes 12s to arm, then blows up the first zombie that steps on it.',
    category: 'instant', cost: 25, cooldown: 20, initialCooldown: 0, health: 300,
    armTime: 12, triggerRange: 58, blastRadius: 70, damage: 1800, fuse: 0.12, oneShot: true, tint: '#b07a4a',
  },
  {
    id: 'snowpea', name: '寒冰射手', nameEn: 'Snow Pea',
    desc: '冰豌豆造成伤害并减速 50%，持续 10 秒（不叠加，取最强并刷新）。', descEn: 'Frozen peas deal damage and slow by 50% for 10s (strongest wins, refreshed).',
    category: 'shooter', cost: 175, cooldown: 7.5, initialCooldown: 0, health: 300,
    damage: 20, interval: 1.5, firstDelay: 0.6, projectile: 'snow', projSpeed: 560, shots: 1,
    slow: { factor: 0.5, duration: 10 }, tint: '#63c6e8',
  },
  {
    id: 'chomper', name: '大嘴花', nameEn: 'Chomper',
    desc: '吞掉前方一只地面僵尸（车辆与巨人除外），咀嚼 14 秒。', descEn: 'Devours one ground zombie ahead (not vehicles or giants), then chews for 14s.',
    category: 'special', cost: 150, cooldown: 7.5, initialCooldown: 0, health: 450,
    damage: 1800, triggerRange: 108, chewTime: 14, tint: '#8a3f9e',
  },
  {
    id: 'repeater', name: '双发射手', nameEn: 'Repeater',
    desc: '每次连续发射两颗豌豆，火力翻倍。', descEn: 'Fires two peas per volley for double the firepower.',
    category: 'shooter', cost: 200, cooldown: 7.5, initialCooldown: 0, health: 300,
    damage: 20, interval: 1.5, firstDelay: 0.6, projectile: 'pea', projSpeed: 560, shots: 2, tint: '#3f8f3a',
  },
  {
    id: 'sunshroom', name: '阳光菇', nameEn: 'Sun-shroom',
    desc: '夜间直接工作；白天会睡觉，需咖啡豆。初始产 20 阳光，60 秒后成长为 25。', descEn: 'Works at night; sleeps in daytime (wake with Coffee Bean). Gives 20 sun, grows to 25 after 60s.',
    category: 'producer', cost: 25, cooldown: 7.5, initialCooldown: 0, health: 300, mushroom: true,
    sun: 20, grownSun: 25, initialSunDelay: 6, sunInterval: 18, growthTime: 60, tint: '#f0d264',
  },
  {
    id: 'gravebuster', name: '墓碑吞噬者', nameEn: 'Grave Buster',
    desc: '只能种在墓碑上，4.5 秒后吞噬墓碑并消失。', descEn: 'Must be planted on a grave. Consumes it in 4.5s and disappears.',
    category: 'special', cost: 75, cooldown: 7.5, initialCooldown: 0, health: 300,
    onlyOnGrave: true, graveTime: 4.5, oneShot: true, tint: '#7b8b6f',
  },
  {
    id: 'iceberg', name: '冰冻生菜', nameEn: 'Iceberg Lettuce',
    desc: '种下即冻结全场可冻结僵尸 4 秒（免疫冻结的僵尸不受影响）。', descEn: 'Instantly freezes all freezable zombies for 4s (freeze-immune zombies unaffected).',
    category: 'instant', cost: 75, cooldown: 30, initialCooldown: 5, health: 300,
    allFreeze: true, freezeDuration: 4, effectTime: 0.5, oneShot: true, tint: '#8fe0c4',
  },
  {
    id: 'coffee', name: '咖啡豆', nameEn: 'Coffee Bean',
    desc: '种在睡着的蘑菇上将其唤醒；夜间蘑菇不需要唤醒。', descEn: 'Plant on a sleeping mushroom to wake it. Not needed at night.',
    category: 'instant', cost: 75, cooldown: 7.5, initialCooldown: 0, health: 300,
    wakeSleeping: true, effectTime: 0.3, oneShot: true, tint: '#7b4a2b',
  },
  {
    id: 'tallnut', name: '高坚果', nameEn: 'Tall-nut',
    desc: '8000 生命的超级屏障，能挡住撑杆跳、海豚跳和跳跳僵尸。', descEn: 'An 8000 HP wall that blocks pole-vaulters, dolphin riders, and pogo zombies.',
    category: 'defense', cost: 125, cooldown: 30, initialCooldown: 10, health: 8000, blocksJump: true, tint: '#a8743e',
  },
  {
    id: 'plantern', name: '灯笼草', nameEn: 'Plantern',
    desc: '照亮周围浓雾，让隐藏的僵尸显形。', descEn: 'Lights up the fog around it, revealing hidden zombies.',
    category: 'special', cost: 25, cooldown: 7.5, initialCooldown: 0, health: 300,
    passive: true, revealRadius: 178, tint: '#f3c64e',
  },
  {
    id: 'cactus', name: '仙人掌', nameEn: 'Cactus',
    desc: '发射尖刺，可以击破气球僵尸的气球。', descEn: 'Fires spikes that can pop Balloon Zombies.',
    category: 'shooter', cost: 125, cooldown: 7.5, initialCooldown: 0, health: 300,
    damage: 26, interval: 1.5, firstDelay: 0.6, projectile: 'spike', projSpeed: 640, shots: 1, antiAir: true, tint: '#4fa35c',
  },
  {
    id: 'threepeater', name: '三线射手', nameEn: 'Threepeater',
    desc: '同时向本行与上下相邻行发射豌豆（共三路）。', descEn: 'Fires peas in its own lane and the adjacent lanes.',
    category: 'shooter', cost: 325, cooldown: 7.5, initialCooldown: 0, health: 300,
    damage: 20, interval: 1.6, firstDelay: 0.7, projectile: 'pea', projSpeed: 560, shots: 1, rowCount: 3, tint: '#4a9b3f',
  },
  {
    id: 'jalapeno', name: '火爆辣椒', nameEn: 'Jalapeno',
    desc: '短暂延迟后烧尽一整行的僵尸，造成 1800 伤害。', descEn: 'After a short fuse, incinerates an entire lane for 1800 damage.',
    category: 'instant', cost: 125, cooldown: 35, initialCooldown: 8, health: 300,
    fuse: 0.8, damage: 1800, rowBlast: true, oneShot: true, tint: '#e3472e',
  },
  {
    id: 'spikeweed', name: '地刺', nameEn: 'Spikeweed',
    desc: '僵尸直接走过；持续刺伤地面僵尸并可扎破冰车，但会被车辆碾碎。', descEn: 'Zombies walk over it. Hurts ground zombies and damages vehicles, but gets crushed by them.',
    category: 'special', cost: 100, cooldown: 7.5, initialCooldown: 0, health: 200,
    walkOver: true, spikeDamage: 20, vehicleDamage: 220, spikeInterval: 0.7, crushDamage: 9999, tint: '#6f8f3a',
  },
  {
    id: 'pumpkin', name: '南瓜头', nameEn: 'Pumpkin',
    desc: '套在植物外层承受啃咬、砸击与爆炸，4000 生命。', descEn: 'A 4000 HP shell placed over a plant, absorbing bites, smashes, and blasts.',
    category: 'defense', cost: 125, cooldown: 20, initialCooldown: 8, health: 4000, kind: 'pumpkin', tint: '#dd812b',
  },
  {
    id: 'magnet', name: '磁力菇', nameEn: 'Magnet-shroom',
    desc: '吸走范围内的铁桶、铁门、头盔、梯子、跳跳杆与矿镐，冷却 12 秒。', descEn: 'Pulls metal armor, ladders, pogo sticks, and pickaxes within range. 12s cooldown.',
    category: 'special', cost: 100, cooldown: 7.5, initialCooldown: 0, health: 300, mushroom: true,
    magnet: true, magnetRadius: 265, interval: 12, firstDelay: 0.8, tint: '#d95d6e',
  },
  {
    id: 'cabbage', name: '卷心菜投手', nameEn: 'Cabbage-pult',
    desc: '抛物线投掷卷心菜，越过障碍与铁栅门，屋顶与浓雾中依然稳定。', descEn: 'Lobs cabbage over obstacles and screen doors. Reliable on roofs.',
    category: 'lobber', cost: 100, cooldown: 7.5, initialCooldown: 0, health: 300,
    lob: true, projectile: 'cabbage', damage: 40, interval: 2.9, firstDelay: 0.8, tint: '#7fbf4d',
  },
  {
    id: 'flowerpot', name: '花盆', nameEn: 'Flower Pot',
    desc: '屋顶专用底座，必须先放花盆才能种其他植物。', descEn: 'Required base on the roof before planting anything else.',
    category: 'special', cost: 25, cooldown: 2.5, initialCooldown: 0, health: 300, kind: 'flowerpot', passive: true, tint: '#c96b45',
  },
  {
    id: 'kernel', name: '玉米投手', nameEn: 'Kernel-pult',
    desc: '投掷玉米粒，有 25% 概率投出黄油定身 3.5 秒。', descEn: 'Lobs kernels with a 25% chance to fling butter, stunning for 3.5s.',
    category: 'lobber', cost: 100, cooldown: 7.5, initialCooldown: 0, health: 300,
    lob: true, projectile: 'kernel', damage: 20, interval: 2.7, firstDelay: 0.8, stunChance: 0.25, stunDuration: 3.5, tint: '#f2cf4a',
  },
  {
    id: 'corncannon', name: '玉米加农炮', nameEn: 'Cob Cannon',
    desc: '20 秒装填；装填完成后点击炮身再选落点，对 3×3 范围造成 1800 伤害。最小射程 210。', descEn: '20s reload. When loaded, click it then pick a target: 3x3 blast for 1800. Min range 210.',
    category: 'lobber', cost: 500, cooldown: 45, initialCooldown: 15, health: 350,
    reloadTime: 20, minRange: 210, damage: 1800, blastRadius: 150, tint: '#e8b93a',
  },
  {
    id: 'lilypad', name: '睡莲', nameEn: 'Lily Pad',
    desc: '水面专用底座，必须先放睡莲才能在水路种其他植物。', descEn: 'Required base on water before planting anything else.',
    category: 'special', cost: 25, cooldown: 3.5, initialCooldown: 0, health: 300, kind: 'lilypad', passive: true, tint: '#4eac54',
  },
  {
    id: 'squash', name: '窝瓜', nameEn: 'Squash',
    desc: '前方出现僵尸时跃起砸下，对落点附近造成 1800 伤害。', descEn: 'Leaps onto a zombie that gets close, dealing 1800 damage in a small area.',
    category: 'instant', cost: 50, cooldown: 20, initialCooldown: 0, health: 300,
    triggerRange: 98, blastRadius: 56, damage: 1800, effectTime: 0.36, oneShot: true, tint: '#8bb84a',
  },
  {
    id: 'blover', name: '三叶草', nameEn: 'Blover',
    desc: '种下即吹走全场气球僵尸，并驱散浓雾 15 秒。', descEn: 'Instantly blows away all Balloon Zombies and clears fog for 15s.',
    category: 'instant', cost: 100, cooldown: 7.5, initialCooldown: 0, health: 300,
    blowAway: true, fogClearDuration: 15, effectTime: 0.8, oneShot: true, tint: '#44b56b',
  },
  {
    id: 'melon', name: '西瓜投手', nameEn: 'Melon-pult',
    desc: '投掷西瓜，造成 80 点直击与 40 点范围溅射伤害。', descEn: 'Lobs watermelons for 80 direct damage plus 40 splash damage.',
    category: 'lobber', cost: 300, cooldown: 12, initialCooldown: 0, health: 300,
    lob: true, projectile: 'melon', damage: 80, splashDamage: 40, splashRadius: 80, interval: 2.9, firstDelay: 0.8, tint: '#3f9d4a',
  },
  {
    id: 'gatling', name: '机枪射手', nameEn: 'Gatling Pea',
    desc: '每次连发四颗豌豆，单体输出极高。', descEn: 'Fires four peas per volley for overwhelming single-target damage.',
    category: 'shooter', cost: 450, cooldown: 35, initialCooldown: 10, health: 300,
    damage: 20, interval: 1.6, firstDelay: 0.7, projectile: 'pea', projSpeed: 600, shots: 4, tint: '#3d7c35',
  },
  {
    id: 'twinsunflower', name: '双子向日葵', nameEn: 'Twin Sunflower',
    desc: '一次产出 50 阳光，大幅强化经济。', descEn: 'Produces 50 sun at once, supercharging your economy.',
    category: 'producer', cost: 150, cooldown: 20, initialCooldown: 5, health: 300,
    sun: 50, initialSunDelay: 7, sunInterval: 22, tint: '#ffd23f',
  },
  {
    id: 'gloom', name: '忧郁菇', nameEn: 'Gloom-shroom',
    desc: '蘑菇（白天需咖啡豆）。每 1.8 秒对周围约 1.4 格范围喷射孢子，清理漏网之鱼。', descEn: 'Mushroom (needs Coffee Bean by day). Sprays spores in a ~1.4 tile radius every 1.8s.',
    category: 'special', cost: 150, cooldown: 7.5, initialCooldown: 0, health: 300, mushroom: true,
    damage: 35, interval: 1.8, firstDelay: 0.8, blastRadius: 134, tint: '#7d4aa8',
  },
  {
    id: 'cattail', name: '香蒲', nameEn: 'Cattail',
    desc: '必须种在睡莲上；发射追踪尖刺，可攻击任意行的气球与地面僵尸。', descEn: 'Must be planted on a Lily Pad. Fires homing spikes at ground or balloon zombies in any lane.',
    category: 'shooter', cost: 225, cooldown: 7.5, initialCooldown: 0, health: 300,
    damage: 35, interval: 1.3, firstDelay: 0.6, projectile: 'homing', projSpeed: 540, shots: 1, homing: true, antiAir: true, tint: '#c9814a',
  },
  {
    id: 'wintermelon', name: '冰西瓜', nameEn: 'Winter Melon',
    desc: '西瓜的范围溅射附带 50% 减速 10 秒；减速不叠加，取最强并刷新。', descEn: 'Watermelon splash also slows by 50% for 10s. Slow does not stack: strongest wins and refreshes.',
    category: 'lobber', cost: 325, cooldown: 10, initialCooldown: 0, health: 300,
    lob: true, projectile: 'wintermelon', damage: 80, splashDamage: 40, splashRadius: 84, interval: 2.9, firstDelay: 0.8,
    slow: { factor: 0.5, duration: 10 }, tint: '#5b9bd5',
  },
  {
    id: 'spikerock', name: '地刺王', nameEn: 'Spikerock',
    desc: '强化地刺：更高伤害，可承受两次车辆碾压（第二次才会被碾碎）。', descEn: 'Upgraded spikes: higher damage, and survives one vehicle pass before being crushed on the next.',
    category: 'special', cost: 150, cooldown: 20, initialCooldown: 5, health: 1400,
    walkOver: true, spikeDamage: 40, vehicleDamage: 460, spikeInterval: 0.65, crushDamage: 700, tint: '#7f739e',
  },
];

export const PLANT_BY_ID: Record<string, PlantDef> = Object.fromEntries(PLANTS.map((p) => [p.id, p]));

/** 选卡界面与推荐卡组常用 id */
export const STARTER_CARDS = ['sunflower', 'peashooter', 'wallnut', 'potatomine'];

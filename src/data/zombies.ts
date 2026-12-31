import type { ZombieDef } from '../engine/types';

/**
 * 僵尸配置表（20 种）。
 * weight 用于无尽模式随机池；brainCost 用于“我是僵尸”解谜。
 * 所有时间单位为秒，速度单位为逻辑像素/秒（棋盘宽 846，普通僵尸约 17px/s）。
 */
export const ZOMBIES: ZombieDef[] = [
  {
    id: 'normal', name: '普通僵尸', nameEn: 'Zombie',
    desc: '最基础的僵尸，慢悠悠地啃食植物。', descEn: 'The basic zombie. Slow, hungry, and relentless.',
    health: 200, speed: 17, damage: 100, biteInterval: 0.9, weight: 10, brainCost: 25, tint: '#7f9a76',
  },
  {
    id: 'flag', name: '旗帜僵尸', nameEn: 'Flag Zombie',
    desc: '举着旗帜，移动更快，通常标志着波次到来。', descEn: 'Waves a flag and moves faster. Usually heralds a wave.',
    health: 200, speed: 25, damage: 100, biteInterval: 0.9, flag: true, weight: 2, brainCost: 25, tint: '#8aa07b',
  },
  {
    id: 'cone', name: '路障僵尸', nameEn: 'Conehead Zombie',
    desc: '头顶路障，护甲 370。', descEn: 'Wears a traffic cone with 370 armor.',
    health: 200, armor: 370, armorType: 'cone', speed: 17, damage: 100, biteInterval: 0.9, weight: 7, brainCost: 50, tint: '#8a9f80',
  },
  {
    id: 'bucket', name: '铁桶僵尸', nameEn: 'Buckethead Zombie',
    desc: '头戴铁桶，护甲 1100，磁力菇可吸走。', descEn: 'Wears a 1100 HP metal bucket. Magnet-shroom can pull it off.',
    health: 200, armor: 1100, armorType: 'bucket', metal: true, speed: 16, damage: 100, biteInterval: 0.9, weight: 5, brainCost: 100, tint: '#889c7e',
  },
  {
    id: 'pole', name: '撑杆跳僵尸', nameEn: 'Pole Vaulting Zombie',
    desc: '快速奔跑，跳过第一株阻挡植物（高坚果可挡）；跳后速度下降。', descEn: 'Runs fast and vaults the first blocking plant (Tall-nut stops it), then slows down.',
    health: 340, speed: 58, damage: 100, biteInterval: 0.9, jump: 'pole', weight: 3, brainCost: 75, tint: '#7e9a79',
  },
  {
    id: 'football', name: '橄榄球僵尸', nameEn: 'Football Zombie',
    desc: '速度快、头盔护甲 900（可被磁力菇吸走），冲劲十足。', descEn: 'Fast with a 900 HP metal helmet (magnet-removable). A real bruiser.',
    health: 400, armor: 900, armorType: 'football', metal: true, speed: 44, damage: 100, biteInterval: 0.9, weight: 2, brainCost: 150, tint: '#7d8f74',
  },
  {
    id: 'newspaper', name: '读报僵尸', nameEn: 'Newspaper Zombie',
    desc: '报纸护甲 200；报纸被打碎后暴怒，速度与伤害翻倍。', descEn: '200 HP newspaper armor. Once it is shredded, he snaps: speed and damage double.',
    health: 200, armor: 200, armorType: 'newspaper', speed: 18, damage: 100, biteInterval: 0.9,
    doubleDamageWhenBerserk: true, weight: 2, brainCost: 50, tint: '#87997a',
  },
  {
    id: 'screen', name: '铁栅门僵尸', nameEn: 'Screen Door Zombie',
    desc: '手持铁栅门护甲 1100，可挡直线子弹；抛物投手可越过铁门直接命中。磁力菇可吸走铁门。', descEn: 'A 1100 HP metal screen door blocks straight shots; lobbed plants bypass it. Magnet-shroom pulls it off.',
    health: 200, armor: 1100, armorType: 'screen', metal: true, speed: 15, damage: 100, biteInterval: 0.9, weight: 3, brainCost: 100, tint: '#84987a',
  },
  {
    id: 'ducky', name: '鸭子救生圈僵尸', nameEn: 'Ducky Tube Zombie',
    desc: '泳池水路常见僵尸，套着鸭子救生圈涉水而来。', descEn: 'A pool-lane zombie floating along in a ducky tube.',
    health: 200, speed: 17, damage: 100, biteInterval: 0.9, poolOnly: true, weight: 4, brainCost: 25, tint: '#839a80',
  },
  {
    id: 'snorkel', name: '潜水僵尸', nameEn: 'Snorkel Zombie',
    desc: '水下潜行时无法被直接攻击，只有啃食植物时浮出水面；爆炸与范围伤害仍可命中。', descEn: 'Untargetable while submerged; surfaces only while eating. Explosions and splash still hit.',
    health: 200, speed: 25, damage: 100, biteInterval: 0.9, poolOnly: true, submerged: true, weight: 2, brainCost: 50, tint: '#7e9c8f',
  },
  {
    id: 'dolphin', name: '海豚骑士僵尸', nameEn: 'Dolphin Rider Zombie',
    desc: '泳池快速突进，跳过第一株阻挡植物（高坚果可挡）；跳后失去海豚并降速。', descEn: 'Fast pool rusher that leaps over the first blocking plant (Tall-nut stops it), then swims on foot.',
    health: 300, speed: 60, damage: 100, biteInterval: 0.9, poolOnly: true, jump: 'dolphin', weight: 2, brainCost: 100, tint: '#7f9b8c',
  },
  {
    id: 'zomboni', name: '冰车僵尸', nameEn: 'Zomboni',
    desc: '驾驶冰车碾压植物；地刺/地刺王可扎车，爆炸与割草机也能摧毁。免疫冻结与减速。', descEn: 'Drives an ice machine that crushes plants. Spikes damage the vehicle; blasts and mowers destroy it. Immune to freeze and slow.',
    health: 300, vehicleHealth: 900, speed: 23, damage: 100, biteInterval: 1.4, vehicle: true, crushPlants: true,
    freezeImmune: true, weight: 1, brainCost: 150, tint: '#7d968f',
  },
  {
    id: 'jack', name: '跳跳僵尸', nameEn: 'Pogo Zombie',
    desc: '踩着跳跳杆不断越过植物（高坚果可挡）；磁力菇吸走跳跳杆后只能步行。', descEn: 'Bounces over plants repeatedly (Tall-nut stops him). Magnet-shroom steals the pogo stick.',
    health: 500, speed: 36, damage: 100, biteInterval: 0.9, jump: 'pogo', metal: true, weight: 2, brainCost: 100, tint: '#85977c',
  },
  {
    id: 'balloon', name: '气球僵尸', nameEn: 'Balloon Zombie',
    desc: '飘在空中，普通子弹打不到，割草机也拦不住；仙人掌、香蒲可击破气球，三叶草直接吹走。', descEn: 'Floats over peas and mowers. Cactus or Cattail can pop the balloon; Blover blows him away.',
    health: 200, speed: 28, damage: 100, biteInterval: 0.9, flying: true, freezeImmune: true, weight: 1, brainCost: 75, tint: '#83977d',
  },
  {
    id: 'digger', name: '矿工僵尸', nameEn: 'Digger Zombie',
    desc: '从地下潜行到最左侧再反向啃食后排植物；磁力菇可吸走矿镐迫使其提前出土，出土后会踩到地刺。', descEn: 'Tunnels to the far left, then eats plants from behind. Magnet-shroom steals the pickaxe to force him up early; spikes hurt him on emergence.',
    health: 400, speed: 34, damage: 100, biteInterval: 0.9, dig: true, metal: true, weight: 1, brainCost: 125, tint: '#8a927a',
  },
  {
    id: 'ladder', name: '梯子僵尸', nameEn: 'Ladder Zombie',
    desc: '把梯子搭在第一株阻挡植物上，之后所有僵尸都能翻越该格；磁力菇可吸走携带或已搭好的梯子。', descEn: 'Places a ladder on the first blocking plant, letting later zombies climb over it. Magnet-shroom removes carried or placed ladders.',
    health: 400, speed: 26, damage: 100, biteInterval: 0.9, ladder: true, metal: true, weight: 2, brainCost: 75, tint: '#87977c',
  },
  {
    id: 'catapult', name: '投篮车僵尸', nameEn: 'Catapult Zombie',
    desc: '停在射程外不断向植物投掷篮球，造成高额单体伤害。', descEn: 'Stops out of reach and lobs basketballs at your plants for heavy single-target damage.',
    health: 500, speed: 17, damage: 80, biteInterval: 3.2, catapult: true, throwRange: 430, weight: 1, brainCost: 150, tint: '#7f957c',
  },
  {
    id: 'gargantuar', name: '巨人僵尸', nameEn: 'Gargantuar',
    desc: '3000 生命的巨汉，一棒砸碎植物；半血时会把小鬼僵尸扔到后排。', descEn: 'A 3000 HP brute who smashes plants flat and hurls an Imp into your back yard at half health.',
    health: 3000, speed: 15, damage: 1800, biteInterval: 2.6, giant: true, throwImp: true, throwThreshold: 0.5, impColRange: [0, 2],
    weight: 1, brainCost: 300, tint: '#798e71',
  },
  {
    id: 'imp', name: '小鬼僵尸', nameEn: 'Imp',
    desc: '被巨人扔进后排的小个子，速度快但很脆。', descEn: 'A tiny, fast pest lobbed into your back lines by a Gargantuar.',
    health: 150, speed: 42, damage: 60, biteInterval: 0.7, imp: true, weight: 0, brainCost: 25, tint: '#8ba37d',
  },
  {
    id: 'bungee', name: '飞贼僵尸', nameEn: 'Bungee Zombie',
    desc: '从空中垂降，2.6 秒后偷走一株高价值植物（玉米加农炮、冰西瓜优先）；期间可被直线火力击落。', descEn: 'Drops from above and steals a high-value plant after 2.6s (Cob Cannon and Winter Melon first). Can be shot down while hovering.',
    health: 300, speed: 0, damage: 0, biteInterval: 1, bungee: true, bungeeDelay: 2.6, freezeImmune: true, weight: 1, brainCost: 150, tint: '#8c9a7d',
  },
];

export const ZOMBIE_BY_ID: Record<string, ZombieDef> = Object.fromEntries(ZOMBIES.map((z) => [z.id, z]));

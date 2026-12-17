import { timed, onEnter, onEvent } from './blockPlans.ts'
import type { GamePlan } from './simInterface.ts'

// Arm the circuit during the escape, after the witnesses have cleared the spill.
export const routeAPlans: GamePlan[] = [
  onEnter('CART_2F_CLEAN', 'T1', 'Z_2F_BALCONY', 90),
  onEvent('MAIN_BREAKER', 'T2', 'panic_spread', 132),
]

export const routeBPlans: GamePlan[] = [
  onEnter('GLASS_SCONCE', 'T2', 'Z_WEST_GLASS', 24),
  onEvent('MAIN_BREAKER', 'T1', 'panic_spread', 66),
]

// Close the road on the return trip. T2 is smoking when T1 reaches the terrace.
export const routeCPlans: GamePlan[] = [
  onEnter('GATE_OIL', 'T1', 'Z_CART_W_SPILL'),
  onEvent('GARDEN_ALARM', 'GATE_OIL', 'crash_block', 300),
  onEnter('GAS_VALVE', 'T1', 'Z_GAS_TERRACE'),
]

export const routeDPlans: GamePlan[] = [
  onEnter('FOUNTAIN_VALVE', 'T1', 'Z_FOUNTAIN'),
  onEvent('GARDEN_POWER', 'FOUNTAIN_VALVE', 'activated', 12),
  timed('SAW_GUARD', 0),
  timed('WINE_SPILL', 780),
]

export const routeEPlans: GamePlan[] = [
  timed('GARDEN_ALARM', 60),
  timed('CHANDELIER_PIN', 0),
  onEnter('CHANDELIER_DROP', 'T2', 'Z_STAGE'),
]

export const routeFPlans: GamePlan[] = [
  timed('FIREWORKS_CONSOLE', 0),
  onEnter('TERRACE_RAIL', 'T2', 'Z_2F_TERRACE', 90),
]

export const routeGPlans: GamePlan[] = [
  timed('EMETIC_VALVE', 0),
  onEnter('RESTROOM_TRAP', 'T1', 'Z_RESTROOM', 60),
  timed('SAW_GUARD', 0),
  timed('WINE_SPILL', 780),
]

// T1 is already waiting at the crossing when T2 reaches the road.
export const routeHPlans: GamePlan[] = [
  timed('GARDEN_ALARM', 0),
  timed('GARDEN_ALARM', 720),
  onEnter('GATE_OVERRIDE', 'T2', 'Z_GATE_ROAD'),
]

export const openings = [
  { title: 'A · 观礼台撞坠 → 东廊喷淋触电', plans: routeAPlans },
  { title: 'B · 玻璃斩首 → 滚头惊客 → 香槟触电', plans: routeBPlans },
  { title: 'C · 车祸改道 → 警铃调离 → 雪茄引爆', plans: routeCPlans },
  { title: 'D · 喷泉触电 → 冰雕圆锯', plans: routeDPlans },
  { title: 'E · 调离保安 → 红毯吊灯双杀', plans: routeEPlans },
  { title: 'F · 烟花高潮 → 露台松栏坍塌空中双杀', plans: routeFPlans },
  { title: 'G · 桌面清洗剂 → 腹痛洗手间溺亡 + 冰雕圆锯', plans: routeGPlans },
  { title: 'H · 二次警报 VIP 撤离 → 贵宾车道车队伏击', plans: routeHPlans },
]

/**
 * Vietnamese Astronomical Lunar Calendar (UTC+7 / Asia/Ho_Chi_Minh)
 * Based on standard astronomical new moon & solar longitude calculations (Meeus / Ho Ngoc Duc).
 */

export interface LunarDate {
  day: number;
  month: number;
  year: number;
  isLeap: boolean;
  lunarAgeDays: number;
  moonPhaseLabel: string;
  moonPhaseKey: 'new' | 'waxing' | 'first_quarter' | 'full' | 'waning' | 'last_quarter';
  tideCycleLabel: 'Triều cường' | 'Triều trung bình' | 'Triều kém';
  tideCycleKey: 'spring' | 'moderate' | 'neap';
}

const PI = Math.PI;
const VIETNAM_TZ = 7;

function intPart(d: number): number {
  return Math.floor(d);
}

/**
 * Compute Julian Day Number (at 12:00 UTC) from Gregorian date (dd, mm, yy).
 */
export function jdFromDate(dd: number, mm: number, yy: number): number {
  const a = intPart((14 - mm) / 12);
  const y = yy + 4800 - a;
  const m = mm + 12 * a - 3;
  let jd =
    dd +
    intPart((153 * m + 2) / 5) +
    365 * y +
    intPart(y / 4) -
    intPart(y / 100) +
    intPart(y / 400) -
    32045;
  if (jd < 2299161) {
    jd = dd + intPart((153 * m + 2) / 5) + 365 * y + intPart(y / 4) - 32083;
  }
  return jd;
}

/**
 * Compute the time of the k-th new moon after the new moon of 1/1/1900 13:52 UCT
 * Returns a Julian Day number in UTC+timeZone.
 */
function getNewMoonDay(k: number, timeZone: number): number {
  const T = k / 1236.85;
  const T2 = T * T;
  const T3 = T2 * T;
  const dr = PI / 180;
  let Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  Jd1 = Jd1 + 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
  let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
  C1 = C1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
  C1 = C1 - 0.0004 * Math.sin(dr * 3 * Mpr);
  C1 = C1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
  C1 = C1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
  C1 = C1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
  C1 = C1 + 0.001 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
  let deltat: number;
  if (T < -11) {
    deltat = 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3;
  } else {
    deltat = -0.000278 + 0.000265 * T + 0.000262 * T2;
  }
  const JdNew = Jd1 + C1 - deltat;
  return intPart(JdNew + 0.5 + timeZone / 24);
}

/**
 * Compute sun longitude sector (0..11) at midnight local time of Julian Day jdn.
 */
function getSunLongitude(jdn: number, timeZone: number): number {
  const T = (jdn - 2451545.5 - timeZone / 24) / 36525;
  const T2 = T * T;
  const dr = PI / 180;
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
  let DL = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
  DL = DL + (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.00029 * Math.sin(dr * 3 * M);
  let L = (L0 + DL) * dr;
  L = L - PI * 2 * intPart(L / (PI * 2));
  return intPart((L / PI) * 6);
}

function getLunarMonth11(yy: number, timeZone: number): number {
  const off = jdFromDate(31, 12, yy) - 2415021;
  const k = intPart(off / 29.530588853);
  let nm = getNewMoonDay(k, timeZone);
  const sunLong = getSunLongitude(nm, timeZone);
  if (sunLong >= 9) {
    nm = getNewMoonDay(k - 1, timeZone);
  }
  return nm;
}

function getLeapMonthOffset(a11: number, timeZone: number): number {
  const k = intPart((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let last = 0;
  let i = 1;
  let arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  do {
    last = arc;
    i++;
    arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  } while (arc !== last && i < 14);
  return i - 1;
}

function classifyMoonPhase(lunarDay: number): {
  moonPhaseLabel: string;
  moonPhaseKey: LunarDate['moonPhaseKey'];
  tideCycleLabel: LunarDate['tideCycleLabel'];
  tideCycleKey: LunarDate['tideCycleKey'];
} {
  let moonPhaseLabel: string;
  let moonPhaseKey: LunarDate['moonPhaseKey'];

  if (lunarDay === 1 || lunarDay === 30) {
    moonPhaseLabel = 'Trăng non (Sóc)';
    moonPhaseKey = 'new';
  } else if (lunarDay >= 7 && lunarDay <= 9) {
    moonPhaseLabel = 'Thượng huyền';
    moonPhaseKey = 'first_quarter';
  } else if (lunarDay >= 14 && lunarDay <= 16) {
    moonPhaseLabel = 'Trăng tròn (Vọng)';
    moonPhaseKey = 'full';
  } else if (lunarDay >= 22 && lunarDay <= 24) {
    moonPhaseLabel = 'Hạ huyền';
    moonPhaseKey = 'last_quarter';
  } else if (lunarDay < 15) {
    moonPhaseLabel = 'Trăng đầu tháng';
    moonPhaseKey = 'waxing';
  } else {
    moonPhaseLabel = 'Trăng cuối tháng';
    moonPhaseKey = 'waning';
  }

  // Southern Vietnam & Mekong Delta spring tides peak around 1-4 and 15-18 Lunar (1-2 day age of tide)
  // Neap tides occur around 7-11 and 22-26 Lunar
  const isSpring =
    lunarDay >= 29 ||
    lunarDay <= 4 ||
    (lunarDay >= 14 && lunarDay <= 18);
  const isNeap =
    (lunarDay >= 7 && lunarDay <= 11) ||
    (lunarDay >= 22 && lunarDay <= 26);

  if (isSpring) {
    return {
      moonPhaseLabel,
      moonPhaseKey,
      tideCycleLabel: 'Triều cường',
      tideCycleKey: 'spring',
    };
  }
  if (isNeap) {
    return {
      moonPhaseLabel,
      moonPhaseKey,
      tideCycleLabel: 'Triều kém',
      tideCycleKey: 'neap',
    };
  }
  return {
    moonPhaseLabel,
    moonPhaseKey,
    tideCycleLabel: 'Triều trung bình',
    tideCycleKey: 'moderate',
  };
}

/**
 * Convert Gregorian date (year, month 1..12, day 1..31) to Vietnamese Lunar Date (UTC+7).
 */
export function solarToLunar(year: number, month: number, day: number): LunarDate {
  const dayNumber = jdFromDate(day, month, year);
  const k = intPart((dayNumber - 2415021.076998695) / 29.530588853);
  let monthStart = getNewMoonDay(k + 1, VIETNAM_TZ);
  if (monthStart > dayNumber) {
    monthStart = getNewMoonDay(k, VIETNAM_TZ);
  }
  let a11 = getLunarMonth11(year, VIETNAM_TZ);
  let b11 = a11;
  let lunarYear: number;
  if (a11 >= monthStart) {
    lunarYear = year;
    a11 = getLunarMonth11(year - 1, VIETNAM_TZ);
  } else {
    lunarYear = year + 1;
    b11 = getLunarMonth11(year + 1, VIETNAM_TZ);
  }
  const lunarDay = dayNumber - monthStart + 1;
  const diff = intPart((monthStart - a11) / 29);
  let lunarLeap = false;
  let lunarMonth = diff + 11;
  if (b11 - a11 > 365) {
    const leapMonthDiff = getLeapMonthOffset(a11, VIETNAM_TZ);
    if (diff >= leapMonthDiff) {
      lunarMonth = diff + 10;
      if (diff === leapMonthDiff) {
        lunarLeap = true;
      }
    }
  }
  if (lunarMonth > 12) {
    lunarMonth = lunarMonth - 12;
  }
  if (lunarMonth >= 11 && diff < 4) {
    lunarYear -= 1;
  }

  const phaseInfo = classifyMoonPhase(lunarDay);
  return {
    day: lunarDay,
    month: lunarMonth,
    year: lunarYear,
    isLeap: lunarLeap,
    lunarAgeDays: lunarDay - 1,
    ...phaseInfo,
  };
}

export function formatLunarShort(lunar: LunarDate): string {
  const dayStr = lunar.day === 1 ? 'Mùng 1' : lunar.day === 15 ? 'Rằm 15' : `${lunar.day}`;
  return `${dayStr}/${lunar.month}${lunar.isLeap ? ' (N)' : ''} ÂL`;
}

export function formatLunarCompact(lunar: LunarDate): string {
  if (lunar.day === 1) {
    return `1/${lunar.month}${lunar.isLeap ? 'N' : ''}`;
  }
  return `${lunar.day}/${lunar.month}`;
}

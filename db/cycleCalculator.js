/**
 * cycleCalculator.js
 * ---------------------------------------------------------
 * Uygulamanın en kritik iş mantığı burada yaşıyor: bir döngünün
 * fazlarını (kanama, foliküler, ovülasyon, luteal) hesaplamak.
 *
 * Tasarım kararı: Tüm hesaplamalar YEREL takvim günü üzerinden
 * yapılır (saat/dakika/saniye/saat dilimi YOK SAYILIR). Bir tarih
 * her zaman "YYYY-MM-DD" string'i olarak tutulur ve gün farkları
 * yerel gece yarısı referans alınarak hesaplanır. Bu, UTC kaymaları
 * yüzünden "bugün 8. gün yerine 7. gün gösteriyor" gibi hatalardan
 * kaçınmak içindir.
 *
 * Sabit varsayım: Luteal faz uzunluğu ~14 gün kabul edilir
 * (kullanıcıdan sorulmaz; tıbbi olarak en stabil faz budur).
 * ---------------------------------------------------------
 */

const LUTEAL_PHASE_LENGTH = 14; // gün — sabit kabul

const PHASES = {
  MENSTRUAL: "menstrual", // Kanama
  FOLLICULAR: "follicular", // Foliküler
  OVULATION: "ovulation", // Ovülasyon
  LUTEAL: "luteal", // Luteal
};

/**
 * "YYYY-MM-DD" formatında bir string'i, yerel saat diliminde
 * saat 00:00 olacak şekilde bir Date nesnesine çevirir.
 * new Date("YYYY-MM-DD") KULLANMIYORUZ çünkü bu, tarayıcıya/Node'a
 * bağlı olarak UTC gece yarısı olarak yorumlanabilir ve yerel saat
 * diliminde bir gün kayabilir.
 */
function parseLocalDate(dateStr) {
  const [year, month, day] = dateStr.split("-").map(Number);
  return new Date(year, month - 1, day, 0, 0, 0, 0);
}

/**
 * Bir Date nesnesini "YYYY-MM-DD" string'ine çevirir (yerel saat).
 */
function formatLocalDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Bugünün tarihini "YYYY-MM-DD" olarak döner (yerel saat).
 */
function getTodayStr() {
  return formatLocalDate(new Date());
}

/**
 * İki "YYYY-MM-DD" tarihi arasındaki tam gün farkını döner.
 * (dateStr2 - dateStr1), gün cinsinden. Negatif olabilir.
 */
function diffInDays(dateStr1, dateStr2) {
  const d1 = parseLocalDate(dateStr1);
  const d2 = parseLocalDate(dateStr2);
  const msPerDay = 24 * 60 * 60 * 1000;
  // Yerel saatte oluşabilecek DST (yaz saati) kaymalarına karşı
  // yuvarlama yapıyoruz; iki tarih de saat 00:00 olduğu için
  // normalde tam sayı çıkar ama Math.round güvenlik payı sağlar.
  return Math.round((d2.getTime() - d1.getTime()) / msPerDay);
}

/**
 * Bir "YYYY-MM-DD" tarihine gün ekler, yeni tarihi aynı formatta döner.
 */
function addDays(dateStr, days) {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + days);
  return formatLocalDate(d);
}

/**
 * Döngü ayarlarından (toplam uzunluk, kanama uzunluğu) faz
 * uzunluklarını hesaplar. Bu fonksiyon SAF (pure) bir fonksiyondur,
 * hiçbir tarih bilgisi almaz, sadece gün sayıları üretir.
 *
 * Mantık (brief'teki örnekle birebir uyumlu):
 * - Kanama: gün 1 → gün (bleedingLength)
 * - Luteal: sondan geriye doğru 14 gün sabit
 * - Ovülasyon: luteal fazın hemen öncesinde, 1-2 günlük dar pencere
 * - Foliküler: kanama bitişi ile ovülasyon penceresi arası kalan gün
 *
 * @param {number} cycleLength - toplam döngü uzunluğu (gün)
 * @param {number} bleedingLength - kanama süresi (gün)
 * @returns {{
 *   menstrual: {startDay: number, endDay: number, length: number},
 *   follicular: {startDay: number, endDay: number, length: number},
 *   ovulation: {startDay: number, endDay: number, length: number},
 *   luteal: {startDay: number, endDay: number, length: number},
 * }}
 */
function computePhaseLengths(cycleLength, bleedingLength) {
  if (!Number.isFinite(cycleLength) || cycleLength < 15 || cycleLength > 60) {
    throw new Error(
      "Döngü uzunluğu 15 ile 60 gün arasında makul bir değer olmalı."
    );
  }
  if (
    !Number.isFinite(bleedingLength) ||
    bleedingLength < 1 ||
    bleedingLength > 14
  ) {
    throw new Error("Kanama süresi 1 ile 14 gün arasında makul bir değer olmalı.");
  }
  if (bleedingLength >= cycleLength) {
    throw new Error("Kanama süresi, toplam döngü uzunluğundan kısa olmalı.");
  }

  // Gün 1 döngünün ilk günüdür (index 1 tabanlı, kullanıcı dostu).
  const menstrualStart = 1;
  const menstrualEnd = bleedingLength;

  // Luteal faz her zaman döngünün son 14 günüdür (sabit varsayım).
  // Eğer toplam döngü 14 günden kısa gibi bir uç durum olursa
  // (yukarıdaki min 15 kontrolü ile zaten engellenir) luteal
  // negatif başlangıca düşmez.
  const lutealLength = Math.min(LUTEAL_PHASE_LENGTH, cycleLength - bleedingLength - 1);
  const lutealStart = cycleLength - lutealLength + 1;
  const lutealEnd = cycleLength;

  // Ovülasyon, luteal fazın hemen öncesinde 1-2 günlük dar bir
  // pencere. Döngü yeterince uzunsa 2 gün, çok kısaysa 1 gün.
  const remainingBeforeLuteal = lutealStart - 1 - menstrualEnd; // foliküler+ovülasyon için kalan gün
  const ovulationLength = remainingBeforeLuteal >= 3 ? 2 : 1;
  const ovulationEnd = lutealStart - 1;
  const ovulationStart = ovulationEnd - ovulationLength + 1;

  // Foliküler faz: kanama bitişi ile ovülasyon penceresi arasında kalan her şey.
  const follicularStart = menstrualEnd + 1;
  const follicularEnd = ovulationStart - 1;
  const follicularLength = Math.max(0, follicularEnd - follicularStart + 1);

  return {
    menstrual: {
      startDay: menstrualStart,
      endDay: menstrualEnd,
      length: bleedingLength,
    },
    follicular: {
      startDay: follicularStart,
      endDay: follicularEnd < follicularStart ? follicularStart - 1 : follicularEnd,
      length: follicularLength,
    },
    ovulation: {
      startDay: ovulationStart,
      endDay: ovulationEnd,
      length: ovulationLength,
    },
    luteal: {
      startDay: lutealStart,
      endDay: lutealEnd,
      length: lutealLength,
    },
  };
}

/**
 * Verilen bir döngü başlangıç tarihi ve ayarlara göre, "referans
 * tarihte" (genelde bugün) döngünün kaçıncı gününde olunduğunu ve
 * hangi fazda olunduğunu hesaplar. Referans tarih, döngü
 * başlangıcından SONRAKİ bir döngüye denk gelebilir; bu durumda
 * kaç tam döngü geçtiğini hesaba katarak doğru "döngü içi günü" bulur.
 *
 * @param {string} cycleStartDate - "YYYY-MM-DD", en son kaydedilen döngü başlangıcı
 * @param {number} cycleLength
 * @param {number} bleedingLength
 * @param {string} [referenceDate] - "YYYY-MM-DD", varsayılan: bugün
 */
function getCurrentCycleStatus(
  cycleStartDate,
  cycleLength,
  bleedingLength,
  referenceDate
) {
  const refDate = referenceDate || getTodayStr();
  const phases = computePhaseLengths(cycleLength, bleedingLength);

  const totalDaysSinceStart = diffInDays(cycleStartDate, refDate);

  // Kaç tam döngü geçmiş olabileceğini hesapla (kullanıcı uzun
  // süredir uygulamayı açmamış olabilir). dayInCycle 1-tabanlıdır.
  const cyclesElapsed = Math.floor(totalDaysSinceStart / cycleLength);
  let dayInCycle = totalDaysSinceStart - cyclesElapsed * cycleLength + 1;

  // Güvenlik payı: dayInCycle her zaman 1..cycleLength aralığında olmalı.
  if (dayInCycle < 1) dayInCycle = 1;
  if (dayInCycle > cycleLength) dayInCycle = cycleLength;

  const currentPhase = getPhaseForDay(dayInCycle, phases);

  // Bir sonraki tahmini regl başlangıç tarihi: mevcut döngü
  // başlangıcından itibaren (cyclesElapsed + 1) döngü sonrası.
  const nextPeriodStart = addDays(
    cycleStartDate,
    (cyclesElapsed + 1) * cycleLength
  );
  const daysUntilNextPeriod = diffInDays(refDate, nextPeriodStart);

  // Bu döngü için ovülasyon tarihi (mutlak tarih).
  const currentCycleAnchor = addDays(cycleStartDate, cyclesElapsed * cycleLength);
  const ovulationDateStart = addDays(currentCycleAnchor, phases.ovulation.startDay - 1);
  const ovulationDateEnd = addDays(currentCycleAnchor, phases.ovulation.endDay - 1);

  return {
    referenceDate: refDate,
    dayInCycle,
    cycleLength,
    bleedingLength,
    currentPhase, // "menstrual" | "follicular" | "ovulation" | "luteal"
    phases,
    cyclesElapsed,
    currentCycleAnchor, // bu döngünün gerçek başlangıç tarihi
    nextPeriodStart,
    daysUntilNextPeriod,
    ovulationDateStart,
    ovulationDateEnd,
    isPeriodApproaching: daysUntilNextPeriod >= 0 && daysUntilNextPeriod <= 3,
  };
}

/**
 * Döngünün X. gününün hangi faza denk geldiğini bulur.
 */
function getPhaseForDay(dayInCycle, phases) {
  if (dayInCycle >= phases.menstrual.startDay && dayInCycle <= phases.menstrual.endDay) {
    return PHASES.MENSTRUAL;
  }
  if (
    phases.follicular.length > 0 &&
    dayInCycle >= phases.follicular.startDay &&
    dayInCycle <= phases.follicular.endDay
  ) {
    return PHASES.FOLLICULAR;
  }
  if (dayInCycle >= phases.ovulation.startDay && dayInCycle <= phases.ovulation.endDay) {
    return PHASES.OVULATION;
  }
  return PHASES.LUTEAL;
}

/**
 * SVG halka çizimi için her fazın açısal (derece) başlangıç/bitiş
 * değerlerini hesaplar. 0 derece = saat 12 yönü (yukarı), saat
 * yönünde ilerler. Toplam 360 derece = cycleLength gün.
 */
function computePhaseArcs(phases, cycleLength) {
  const degreesPerDay = 360 / cycleLength;
  const order = [PHASES.MENSTRUAL, PHASES.FOLLICULAR, PHASES.OVULATION, PHASES.LUTEAL];
  const arcs = {};
  for (const key of order) {
    const phase = phases[key];
    if (!phase || phase.length <= 0) {
      arcs[key] = { startDeg: 0, endDeg: 0, length: 0 };
      continue;
    }
    const startDeg = (phase.startDay - 1) * degreesPerDay;
    const endDeg = phase.endDay * degreesPerDay;
    arcs[key] = { startDeg, endDeg, length: phase.length };
  }
  return arcs;
}

module.exports = {
  PHASES,
  LUTEAL_PHASE_LENGTH,
  parseLocalDate,
  formatLocalDate,
  getTodayStr,
  diffInDays,
  addDays,
  computePhaseLengths,
  getCurrentCycleStatus,
  getPhaseForDay,
  computePhaseArcs,
};

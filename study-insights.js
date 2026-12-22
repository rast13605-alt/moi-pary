/* moi-pary-build:94 */
(function (root, factory) {
  const api=factory();api.BUILD=94;
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MoiParyStudyInsights = api;
})(globalThis, function () {
  'use strict';
  const DAY = 86400000;

  function dayNumber(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const time = Date.parse(value + 'T00:00:00Z');
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
    return time / DAY;
  }

  function dateAt(day) {
    return new Date(day * DAY).toISOString().slice(0, 10);
  }

  function rounded(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  function average(sum, count) {
    return count ? rounded(sum / count) : null;
  }

  function summarizeStudyGrades(grades, today) {
    const end = dayNumber(today);
    if (end === null) throw new RangeError('Expected a valid YYYY-MM-DD date');
    const recentStart = end - 29;
    const previousStart = end - 59;
    const groups = new Map();
    const input = Array.isArray(grades) ? grades : [];
    let validCount = 0, undatedCount = 0;

    for (const grade of input) {
      if (!grade || typeof grade.subject !== 'string') continue;
      const subject = grade.subject.trim().replace(/\s+/g, ' ');
      const rawValue = grade.value;
      if (!subject || (typeof rawValue !== 'number' && typeof rawValue !== 'string') ||
          (typeof rawValue === 'string' && !rawValue.trim())) continue;
      const value = Number(rawValue);
      if (!Number.isFinite(value) || value < 1 || value > 5) continue;
      const key = subject.normalize('NFKC').toLowerCase();
      if (!groups.has(key)) groups.set(key, {
        subject, count: 0, sum: 0, recentCount: 0, recentSum: 0, previousCount: 0, previousSum: 0
      });
      const group = groups.get(key);
      validCount++;
      group.count++;
      group.sum += value;
      const day = grade.photoDateUnknown ? null : dayNumber(grade.date);
      if (day === null) { undatedCount++; continue; }
      if (day >= recentStart && day <= end) {
        group.recentCount++;
        group.recentSum += value;
      } else if (day >= previousStart && day < recentStart) {
        group.previousCount++;
        group.previousSum += value;
      }
    }

    const subjects = Array.from(groups.values(), group => {
      const recentAverage = average(group.recentSum, group.recentCount);
      const previousAverage = average(group.previousSum, group.previousCount);
      const change = group.recentCount && group.previousCount
        ? rounded(group.recentSum / group.recentCount - group.previousSum / group.previousCount) : null;
      const reasons = [];
      if (group.recentCount >= 2 && recentAverage < 4) reasons.push('recent_average_below_4');
      if (group.recentCount >= 2 && group.previousCount >= 2 && change <= -0.5) reasons.push('recent_average_decreased');
      return {
        subject: group.subject, count: group.count, average: average(group.sum, group.count),
        recentCount: group.recentCount, recentAverage, previousCount: group.previousCount, previousAverage, change, reasons
      };
    }).sort((a, b) => a.subject.localeCompare(b.subject, 'ru'));

    return {
      asOf: today,
      recent: { from: dateAt(recentStart), to: today },
      previous: { from: dateAt(previousStart), to: dateAt(recentStart - 1) },
      validCount, excludedCount: input.length - validCount, undatedCount,
      subjects,
      prioritySubjects: subjects.filter(subject => subject.reasons.length).map(subject => subject.subject)
    };
  }

  return { summarizeStudyGrades };
});

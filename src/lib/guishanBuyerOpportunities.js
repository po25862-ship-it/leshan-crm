import { useEffect, useState } from 'react';
import { matchPropertiesForNeed } from './needsMatch';
import { normalizeNeedRanges, toNum } from './needsFields';

const refreshInterval = 5 * 60 * 1000;
const parkingText = { none: '無', flat: '坡道平面車位', mechanical: '機械車位', present: '有車位' };

export function useGuishanBuyerOpportunities(user) {
  const [opportunities, setOpportunities] = useState([]);
  useEffect(() => {
    if (typeof user?.getIdToken !== 'function') return undefined;
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden) return;
      try {
        const token = await user.getIdToken();
        const response = await fetch('/api/market-catalog?workbench=buyers', {
          headers: { Authorization: 'Bearer ' + token }, signal: controller.signal,
        });
        const data = response.ok ? await response.json() : null;
        if (!controller.signal.aborted && Array.isArray(data?.opportunities)) setOpportunities(data.opportunities);
      } catch {
        // The existing buyer and internal matching workflows also work when the market feed is unavailable.
      }
    }
    refresh();
    const timer = window.setInterval(refresh, refreshInterval);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [user]);
  return opportunities;
}

function asProperty(row) {
  return {
    id: row.key, status: 'active', title: row.title, address: row.address, area: '桃園市龜山區',
    communityName: row.community, category: row.category, totalPrice: row.price, mainBuildingPing: row.mainArea,
    floor: row.floor, layout: [row.rooms, row.halls, row.baths].map((value) => value ?? '').join('/'),
    parkingDescription: parkingText[row.parkingType] || '', age: row.age ?? '',
  };
}

function eligibleActivity(row, min, max) {
  if (!(row.price > 0) || min !== null && row.price < min || max !== null && row.price > max) return null;
  return row.changes
    .filter(({ type, before, after }) => ['added', 'returned'].includes(type) ||
      type === 'reduced' && max !== null && before > max && after > 0 && after <= max && (min === null || after >= min))
    .sort((a, b) => b.at - a.at)[0] || null;
}

function passesAvailabilityCriteria(need, row) {
  if (need.excludeMechanicalParking && !['none', 'flat'].includes(row.parkingType)) return false;
  const floor = String(row.floor || '').normalize('NFKC').trim();
  if (need.excludeGroundFloor && !/\d/.test(floor)) return false;
  if (need.excludeTopFloor && !/^\s*(?:B|-)?\d+\s*\/\s*\d+\s*(?:樓|層)?$/i.test(floor)) return false;
  return true;
}

export function getGuishanBuyerMatches(needs, opportunities) {
  const matches = new Map();
  const listings = opportunities.map((row) => ({ row, property: asProperty(row) }));
  for (const need of needs) {
    if (!need.contactId || (need.statusTag || '正在找') !== '正在找') continue;
    const ranges = normalizeNeedRanges(need);
    const min = toNum(ranges.budgetMin);
    const max = toNum(ranges.budgetMax);
    if (!matches.has(need.contactId)) matches.set(need.contactId, new Map());
    const best = matches.get(need.contactId);
    for (const { row, property } of listings) {
      const change = eligibleActivity(row, min, max);
      if (!change || !passesAvailabilityCriteria(need, row)) continue;
      const [fit] = matchPropertiesForNeed(need, [property]);
      if (!fit || fit.percent < 80) continue;
      const previous = best.get(row.groupId);
      if (previous && (previous.percent > fit.percent || previous.percent === fit.percent && previous.change.at >= change.at)) continue;
      best.set(row.groupId, { ...row, change, percent: fit.percent, reasons: fit.reasons });
    }
  }
  return new Map([...matches].map(([contactId, entries]) => [
    contactId, [...entries.values()].sort((a, b) => b.change.at - a.change.at || b.percent - a.percent),
  ]));
}

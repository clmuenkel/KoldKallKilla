export const GHL_HOME_SERVICES_TAG = "ghl_home_services";
export const REAL_MONEY_GETTERS_TAG = "real_money_getters";
export const MONEY_MAKERS_GHL_TAG = "money_makers_ghl";
export const GHL_REVIEWED_TAG = "ghl_home_services_reviewed";

type Lead = {
  id: string; tags: string[] | null; company_name: string | null;
  company_id: string | null; stage: string | null; status: string | null;
  dialer_status: string | null; total_calls: number | null;
  phone: string | null; mobile: string | null;
  next_call_date?: string | null; next_follow_up?: string | null;
  dialer_paused_until?: string | null; dialer_pause_reason_code?: string | null;
  is_aaa?: boolean | null;
};

export function isGhlPoolMember(c: Lead, pausedCompanies: ReadonlySet<string>, tag = GHL_HOME_SERVICES_TAG): boolean {
  return !!c.tags?.includes(tag)
    && c.status === "active" && c.dialer_status === "active"
    && !["won", "lost"].includes(c.stage || "")
    && (c.total_calls || 0) < 10 && !!(c.phone?.trim() || c.mobile?.trim())
    && !c.dialer_paused_until && !c.dialer_pause_reason_code
    && (!c.company_id || !pausedCompanies.has(c.company_id));
}

export function isGhlCallable(c: Lead, pausedCompanies: ReadonlySet<string>, now = new Date(), tag = GHL_HOME_SERVICES_TAG): boolean {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  if (tag === REAL_MONEY_GETTERS_TAG) return isGhlPoolMember(c, pausedCompanies, tag);
  return isGhlPoolMember(c, pausedCompanies, tag)
    && (!c.next_call_date || c.next_call_date <= today)
    && (!c.next_follow_up || Date.parse(c.next_follow_up) <= now.getTime());
}

export function compareGhlContacts(a: Lead, b: Lead): number {
  return Number(!!b.tags?.includes(GHL_REVIEWED_TAG)) - Number(!!a.tags?.includes(GHL_REVIEWED_TAG))
    || Number(b.is_aaa === true) - Number(a.is_aaa === true)
    || (a.company_name || "").localeCompare(b.company_name || "") || a.id.localeCompare(b.id);
}

export async function loadAllGhlContacts<T>(fetchPage: (from: number, to: number) => Promise<T[]>): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += 1000) {
    const batch = await fetchPage(from, from + 999);
    all.push(...batch);
    if (batch.length < 1000) return all;
  }
}

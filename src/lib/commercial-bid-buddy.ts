export const COMMERCIAL_BID_BUDDY_TAG = "commercial_bid_buddy";

export function isBidBuddyCallable(contact: {
  stage: string | null;
  status: string | null;
  dialer_status: string | null;
  total_calls: number | null;
  company_id: string | null;
  tags?: string[] | null;
}, pausedCompanyIds: ReadonlySet<string>): boolean {
  return !["won", "lost"].includes(contact.stage || "")
    && !contact.tags?.includes("bidbuddy_identity_review")
    && (!contact.status || contact.status === "active")
    && (!contact.dialer_status || contact.dialer_status === "active")
    && (contact.total_calls || 0) < 10
    && (!contact.company_id || !pausedCompanyIds.has(contact.company_id));
}

type StarredContact = { is_aaa?: boolean | null };
type RankedContact = StarredContact & { id: string; tags: string[] | null; company_name: string | null };

export function selectBidBuddyStars<T extends StarredContact>(contacts: T[], starredOnly: boolean): T[] {
  return starredOnly ? contacts.filter(contact => contact.is_aaa === true) : contacts;
}

export function compareBidBuddyContacts(a: RankedContact, b: RankedContact): number {
  const rank = (c: RankedContact) => c.tags?.includes("bidbuddy_commercial_plumbing") ? 0
    : c.tags?.includes("bidbuddy_other_commercial_trade") ? 1 : 2;
  return Number(b.is_aaa === true) - Number(a.is_aaa === true)
    || rank(a) - rank(b)
    || (a.company_name || "").localeCompare(b.company_name || "")
    || a.id.localeCompare(b.id);
}

export const BID_BUDDY_MISSED_LOOKBACK_DAYS = 45;
const DAY_MS = 86_400_000;

type MissedBidBuddyMeeting = {
  contact_id: string | null;
  company_id: string | null;
  title: string;
  scheduled_at: string;
};

type BidBuddyLead = Parameters<typeof isBidBuddyCallable>[0] & RankedContact;

const normalizeCompany = (name?: string | null) => (name || "")
  .normalize("NFKD").toLowerCase().replace(/['’]/g, "")
  .replace(/[^a-z0-9]+/g, " ").trim()
  .replace(/(?:\s+(?:llc|inc|corp|ltd|llp|lp))+$/, "");

function companyInTitle(company: string, title: string) {
  return company.length >= 3 && ` ${title} `.includes(` ${company} `);
}

function sameCompanyName(a: string, b: string) {
  if (!a || !b) return false;
  if (companyInTitle(a, b) || companyInTitle(b, a)) return true;
  const initialSuffix = (name: string) => {
    const [first, ...rest] = name.split(" ");
    return first.length >= 3 && rest.length ? first + rest.map(word => word[0]).join("") : "";
  };
  return a === initialSuffix(b) || b === initialSuffix(a);
}

/** Recognize the other party only when the title explicitly names our side. */
function meetingTitleCompany(title: string): string | undefined {
  const split = title.split(/\s+(?:[x×]|[-–—]|\|)\s+/i).map(normalizeCompany);
  if (split.length !== 2) return undefined;
  const isOurs = (side: string) => /^(?:evios(?: hq|hq)?|bid ?buddy)$/.test(side);
  if (isOurs(split[0]) && !isOurs(split[1])) return split[1];
  if (isOurs(split[1]) && !isOurs(split[0])) return split[0];
  return undefined;
}

/** Require a real missed-meeting/contact link; a trade keyword alone is not proof of fit. */
export function filterRecentBidBuddyMisses<T extends BidBuddyLead>(
  mixedQueue: readonly T[],
  meetings: readonly MissedBidBuddyMeeting[],
  taggedContacts: readonly BidBuddyLead[],
  pausedCompanies: ReadonlySet<string>,
  now = new Date(),
): T[] {
  const end = now.getTime();
  const cutoff = end - BID_BUDDY_MISSED_LOOKBACK_DAYS * DAY_MS;
  const taggedIds = new Set<string>();
  const companyIds = new Set<string>();
  const companyNames = new Set<string>();
  for (const lead of taggedContacts) {
    if (!lead.tags?.includes(COMMERCIAL_BID_BUDDY_TAG) || lead.tags.includes("bidbuddy_identity_review")) continue;
    taggedIds.add(lead.id);
    if (lead.company_id) companyIds.add(lead.company_id);
    const name = normalizeCompany(lead.company_name);
    if (name) companyNames.add(name);
  }

  const meetingsByContact = new Map<string, MissedBidBuddyMeeting[]>();
  for (const row of meetings) {
    const date = Date.parse(row.scheduled_at);
    if (!row.contact_id || !Number.isFinite(date) || date < cutoff || date > end) continue;
    const group = meetingsByContact.get(row.contact_id) ?? [];
    group.push(row);
    meetingsByContact.set(row.contact_id, group);
  }

  return mixedQueue.filter((lead) => {
    // A booked meeting can mark the dialer contact as converted. That is
    // expected here: this human-driven queue exists to rebook those contacts.
    if (lead.tags?.includes("bidbuddy_identity_review") ||
        ["won", "lost"].includes(lead.stage || "") || lead.dialer_status === "paused" ||
        (lead.status && lead.status !== "active") ||
        (lead.company_id && pausedCompanies.has(lead.company_id))) return false;
    const meetingsForLead = meetingsByContact.get(lead.id);
    if (!meetingsForLead?.length) return false;
    const company = normalizeCompany(lead.company_name);
    const tagged = taggedIds.has(lead.id) || lead.tags?.includes(COMMERCIAL_BID_BUDDY_TAG);
    return meetingsForLead.some((row) => {
      if (row.company_id && pausedCompanies.has(row.company_id)) return false;
      if (row.company_id && lead.company_id && row.company_id !== lead.company_id) return false;
      const counterparty = meetingTitleCompany(row.title);
      if (counterparty && company &&
          !sameCompanyName(company, counterparty)) return false;
      const title = normalizeCompany(row.title);
      if (tagged && (counterparty || companyInTitle(company, title) ||
          (row.company_id && row.company_id === lead.company_id && !/^meeting with /i.test(row.title)) ||
          /^missed meeting$/i.test(row.title))) return true;
      if (/\bbid\s*buddy\b/.test(title)) return true;
      if (row.company_id && companyIds.has(row.company_id) && !/^meeting with /i.test(row.title)) return true;
      return companyInTitle(company, title) && (
        companyNames.has(company) || !!(lead.company_id && companyIds.has(lead.company_id))
      );
    });
  });
}

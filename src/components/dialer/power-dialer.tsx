"use client";

import { useGhlHomeServices, useGhlCompanyPauses } from "@/hooks/use-ghl-home-services";
import { isGhlPoolMember, isGhlCallable, compareGhlContacts, MONEY_MAKERS_GHL_TAG, REAL_MONEY_GETTERS_TAG } from "@/lib/ghl-home-services";

import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import { useDialerStore } from "@/stores/dialer-store";
import { useCallTimer } from "@/hooks/use-call-timer";
import { useContacts } from "@/hooks/use-contacts";
import { useCompanyColleagues, useCompanies } from "@/hooks/use-companies";
import { useDialerAutosave, useHydrateDraft } from "@/hooks/use-dialer-autosave";
import { useDialerShortcuts, useShortcutsHelp, DIALER_SHORTCUTS } from "@/hooks/use-keyboard-shortcuts";
import { useLogCall, useContactsCalledToday } from "@/hooks/use-calls";
import { useCreateSession, usePauseSession, useResumeSession } from "@/hooks/use-sessions";
import { useUpdateContact, useContact } from "@/hooks/use-contacts";
import { useFollowUpsDue, useMissedMeetingContacts, useRecentMissedMeetingEvidence, useDismissMissedMeeting, useAddToMissedMeetings } from "@/hooks/use-followups";
import { useCommercialPlumbers } from "@/hooks/use-commercial-plumbers";
import { useCommercialBidBuddy, useBidBuddyCompanyPauses } from "@/hooks/use-commercial-bid-buddy";
import { isBidBuddyCallable, compareBidBuddyContacts, filterRecentBidBuddyMisses, selectBidBuddyStars } from "@/lib/commercial-bid-buddy";
import { FollowUpControl } from "@/components/contacts/follow-up-control";
import { RemoveFollowUpButton } from "@/components/contacts/remove-follow-up-button";
import { useSearchParams } from "next/navigation";
import { CallQueue } from "./call-queue";
import { ContactPanelCompact } from "./contact-panel";
import { CallControlsHeader } from "./call-controls";
import { NotesAndTasks } from "./notes-and-tasks";
import { BloatFixDialog, useBloatStatus } from "./bloat-fix-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { STAGES } from "@/lib/constants";
import { cn, isDueOrNew, isPauseExpired, googleVoiceDialUrl } from "@/lib/utils";
import { 
  getContactTimezone, 
  getTimezoneGroup, 
  getBusinessHourStatus,
  getTimezoneGroupLabel,
  getLocalTimeShort,
  TIMEZONE_GROUPS,
  type TimezoneGroup,
  type BusinessHourStatus,
} from "@/lib/timezone";
import { 
  Phone, 
  Zap, 
  Users, 
  Save, 
  Filter, 
  Building2,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Keyboard,
  X,
  Clock,
  PhoneOff,
  Loader2,
  Calendar,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { useAuthId } from "@/hooks/use-auth";
import type { Contact } from "@/types/database";

type FilterMode = "stage" | "company" | "all" | "missed_meetings" | "follow_ups_due" | "commercial_plumbers" | "commercial_bid_buddy" | "ghl_home_services" | "money_makers_ghl" | "real_money_getters";

const CATEGORY_MODES: FilterMode[] = ["real_money_getters", "money_makers_ghl", "ghl_home_services", "missed_meetings", "follow_ups_due", "commercial_plumbers"];

// Representative timezone per group (for business-hours display). Pure — module level.
function getRepresentativeTimezone(group: TimezoneGroup): string | null {
  switch (group) {
    case "pacific": return "America/Los_Angeles";
    case "mountain": return "America/Denver";
    case "central": return "America/Chicago";
    case "eastern": return "America/New_York";
    case "alaska": return "America/Anchorage";
    case "hawaii": return "America/Honolulu";
    default: return null;
  }
}

// Keyboard Shortcuts Help Panel
function ShortcutsHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <Card className="w-full max-w-md mx-4 shadow-2xl">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-lg flex items-center gap-2">
              <Keyboard className="h-5 w-5" />
              Keyboard Shortcuts
            </CardTitle>
            <Button variant="ghost" size="icon" onClick={onClose} className="h-8 w-8">
              <X className="h-4 w-4" />
            </Button>
          </div>
          <CardDescription>
            Use these shortcuts for faster dialing
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="grid grid-cols-2 gap-2">
            {DIALER_SHORTCUTS.map((shortcut) => (
              <div
                key={shortcut.key}
                className="flex items-center justify-between p-2 rounded-lg bg-muted/50"
              >
                <span className="text-sm text-muted-foreground">{shortcut.description}</span>
                <kbd className="px-2 py-1 bg-background rounded border text-xs font-mono font-semibold">
                  {shortcut.key}
                </kbd>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground mt-4 text-center">
            Press <kbd className="px-1.5 py-0.5 bg-muted rounded text-[10px] font-mono">?</kbd> to toggle this menu
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

const NOTES_WIDTH_KEY = "dialer_notes_width";
const NOTES_WIDTH_MIN = 280;
const NOTES_WIDTH_MAX = 720;

export function PowerDialer() {
  const userId = useAuthId()!;
  const notesInputRef = useRef<HTMLTextAreaElement>(null);

  // Resizable notes column (drag handle on its left edge; persisted).
  const [notesWidth, setNotesWidth] = useState(320);
  // On phones the 3 columns collapse into one; this picks which is shown.
  const [mobilePanel, setMobilePanel] = useState<"queue" | "contact" | "notes">("contact");
  useEffect(() => {
    const saved = Number(localStorage.getItem(NOTES_WIDTH_KEY));
    if (saved >= NOTES_WIDTH_MIN && saved <= NOTES_WIDTH_MAX) setNotesWidth(saved);
  }, []);
  const startNotesResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = notesWidth;
    const onMove = (ev: MouseEvent) => {
      // Dragging left (smaller clientX) widens the notes column.
      const next = Math.min(NOTES_WIDTH_MAX, Math.max(NOTES_WIDTH_MIN, startW + (startX - ev.clientX)));
      setNotesWidth(next);
    };
    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.userSelect = "";
      setNotesWidth((w) => {
        localStorage.setItem(NOTES_WIDTH_KEY, String(w));
        return w;
      });
    };
    document.body.style.userSelect = "none";
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }, [notesWidth]);

  // Session setup state
  const [filterMode, setFilterMode] = useState<FilterMode>("stage");
  const [bidBuddyStarredOnly, setBidBuddyStarredOnly] = useState(false);
  const [bidBuddyMissesOnly, setBidBuddyMissesOnly] = useState(false);
  const [selectedStages, setSelectedStages] = useState<string[]>(["fresh"]);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("");
  const [requirePhone, setRequirePhone] = useState(true);
  const [enableCadence, setEnableCadence] = useState(true); // Cadence filtering enabled by default
  const [noWebsiteOnly, setNoWebsiteOnly] = useState(false);
  const [selectedTimezones, setSelectedTimezones] = useState<string[]>(["all"]); // "all" or specific timezone groups
  const [empMin, setEmpMin] = useState<string>(""); // employee-count filter (blank = no bound)
  const [empMax, setEmpMax] = useState<string>("");

  const {
    isActive,
    isViewingHome,
    queue,
    currentContact,
    currentIndex,
    isCallActive,
    callDuration,
    timestampedNotes,
    notes,
    outcome,
    disposition,
    confirmedBudget,
    confirmedAuthority,
    confirmedNeed,
    confirmedTimeline,
    selectedPhoneType,
    sessionDbId,
    getSelectedPhone,
    setOutcome,
    startSession,
    startCall,
    endCall,
    nextContact,
    previousContact,
    skipContact,
    addTimestampedNote,
    updateTimestampedNote,
    deleteTimestampedNote,
    goToContact,
    pruneQueue,
  } = useDialerStore();
  
  const logCall = useLogCall();
  const updateContact = useUpdateContact();
  const dismissMissed = useDismissMissedMeeting();
  const addMissed = useAddToMissedMeetings();
  // Live copy of the current contact so the follow-up controls reflect changes
  // immediately (the store `currentContact` is a session snapshot that doesn't
  // update when next_follow_up changes).
  const { data: liveCurrentContact } = useContact(currentContact?.id ?? "");
  
  // Session management hooks
  const createSession = useCreateSession();
  const pauseSessionDb = usePauseSession();
  const resumeSessionDb = useResumeSession();
  
  // Same-day recall prevention - contacts called today are filtered out
  const { data: contactsCalledToday, isLoading: loadingCalledToday } = useContactsCalledToday();
  
  // Keyboard shortcuts help
  const { showHelp, setShowHelp } = useShortcutsHelp();

  // Fetch only in-pool contacts so dialer counts and queue match "In pool" on contacts page
  const { data: allContacts, isLoading: loadingContacts } = useContacts({ dialerPool: "in_pool" });

  // Human-curated category queues (NOT the auto-dialer pool). These intentionally
  // bypass the in-pool restriction so meeting/proposal-stage contacts still surface.
  const { data: followUpsDue } = useFollowUpsDue();
  const { data: mixedMissedMeetingContacts, error: missedMeetingsError } = useMissedMeetingContacts();
  const { data: recentMissedMeetingEvidence, error: missedEvidenceError } =
    useRecentMissedMeetingEvidence(userId, filterMode === "missed_meetings" && bidBuddyMissesOnly);
  const { data: commercialPlumbers } = useCommercialPlumbers();
  const { data: bidBuddyContacts, isLoading: loadingBidBuddy, error: bidBuddyError } = useCommercialBidBuddy();
  const sessionCategory = useDialerStore(state => state.sessionCategory);
  const { data: bidBuddyPausedCompanies, isLoading: loadingBidBuddyPauses, error: bidBuddyPausesError } = useBidBuddyCompanyPauses();
  const bidBuddyPausedCompanyIds = useMemo(() => new Set(bidBuddyPausedCompanies?.map(c => c.id)), [bidBuddyPausedCompanies]);
  const callableBidBuddy = useMemo(() => {
    if (!bidBuddyPausedCompanies || bidBuddyPausesError || bidBuddyError) return [];
    const eligible = bidBuddyContacts?.filter(c => isBidBuddyCallable(c, bidBuddyPausedCompanyIds)) ?? [];
    return selectBidBuddyStars(eligible, bidBuddyStarredOnly);
  }, [bidBuddyContacts, bidBuddyPausedCompanies, bidBuddyPausedCompanyIds, bidBuddyPausesError, bidBuddyError, bidBuddyStarredOnly]);

  const { data: ghlContacts, isLoading: loadingGhl, error: ghlError } = useGhlHomeServices();
  const { data: moneyContacts, isLoading: loadingMoney, error: moneyError } = useGhlHomeServices(MONEY_MAKERS_GHL_TAG);
  const { data: realMoneyContacts, isLoading: loadingRealMoney, error: realMoneyError } = useGhlHomeServices(REAL_MONEY_GETTERS_TAG);
  const { data: ghlPauses, isLoading: loadingGhlPauses, error: ghlPausesError } = useGhlCompanyPauses();
  const ghlPausedIds = useMemo(() => new Set(ghlPauses?.map(c => c.id)), [ghlPauses]);
  const callableGhl = useMemo(() => {
    if (!ghlContacts || !ghlPauses || ghlError || ghlPausesError) return [];
    return ghlContacts.filter(c => isGhlCallable(c, ghlPausedIds));
  }, [ghlContacts, ghlPauses, ghlError, ghlPausesError, ghlPausedIds]);
  const callableMoney = useMemo(() => {
    if (!moneyContacts || !ghlPauses || moneyError || ghlPausesError) return [];
    return moneyContacts.filter(c => isGhlCallable(c, ghlPausedIds, new Date(), MONEY_MAKERS_GHL_TAG));
  }, [moneyContacts, ghlPauses, moneyError, ghlPausesError, ghlPausedIds]);
  useEffect(() => {
    if (sessionCategory !== MONEY_MAKERS_GHL_TAG || !moneyContacts || !ghlPauses || moneyError || ghlPausesError) return;
    const latest = new Map(moneyContacts.map(c => [c.id, c]));
    pruneQueue(contact => {
      const current = latest.get(contact.id);
      return !current || !isGhlCallable(current, ghlPausedIds, new Date(), MONEY_MAKERS_GHL_TAG);
    });
  }, [sessionCategory, moneyContacts, ghlPauses, moneyError, ghlPausesError, ghlPausedIds, queue.length, pruneQueue]);
  const callableRealMoney = useMemo(() => {
    if (!realMoneyContacts || !ghlPauses || realMoneyError || ghlPausesError) return [];
    return realMoneyContacts.filter(c => isGhlCallable(c, ghlPausedIds, new Date(), REAL_MONEY_GETTERS_TAG));
  }, [realMoneyContacts, ghlPauses, realMoneyError, ghlPausesError, ghlPausedIds]);
  const realMoneyPool = useMemo(() => {
    if (!realMoneyContacts || !ghlPauses || realMoneyError || ghlPausesError) return [];
    return realMoneyContacts.filter(c => isGhlPoolMember(c, ghlPausedIds, REAL_MONEY_GETTERS_TAG));
  }, [realMoneyContacts, ghlPauses, realMoneyError, ghlPausesError, ghlPausedIds]);
  useEffect(() => {
    if (sessionCategory !== REAL_MONEY_GETTERS_TAG || !realMoneyContacts || !ghlPauses || realMoneyError || ghlPausesError) return;
    const latest = new Map(realMoneyContacts.map(c => [c.id, c]));
    pruneQueue(contact => {
      const current = latest.get(contact.id);
      return !current || !isGhlPoolMember(current, ghlPausedIds, REAL_MONEY_GETTERS_TAG);
    });
  }, [sessionCategory, realMoneyContacts, ghlPauses, realMoneyError, ghlPausesError, ghlPausedIds, queue.length, pruneQueue]);
  useEffect(() => {
    if (sessionCategory !== "ghl_home_services" || !ghlContacts || !ghlPauses || ghlError || ghlPausesError) return;
    const latest = new Map(ghlContacts.map(c => [c.id, c]));
    pruneQueue(contact => {
      const current = latest.get(contact.id);
      return !current || !isGhlCallable(current, ghlPausedIds);
    });
  }, [sessionCategory, ghlContacts, ghlPauses, ghlError, ghlPausesError, ghlPausedIds, queue.length, pruneQueue]);

  const bidBuddyMissesUnavailable = !!(missedMeetingsError || missedEvidenceError || bidBuddyError || bidBuddyPausesError);
  const bidBuddyMissesLoading = !bidBuddyMissesUnavailable &&
    (!mixedMissedMeetingContacts || !recentMissedMeetingEvidence || !bidBuddyContacts || !bidBuddyPausedCompanies);
  const missedMeetingContacts = useMemo(() => {
    if (!bidBuddyMissesOnly) return mixedMissedMeetingContacts;
    if (bidBuddyMissesUnavailable || bidBuddyMissesLoading) return [];
    return filterRecentBidBuddyMisses(
      mixedMissedMeetingContacts ?? [], recentMissedMeetingEvidence ?? [],
      bidBuddyContacts ?? [], bidBuddyPausedCompanyIds,
    );
  }, [bidBuddyMissesOnly, bidBuddyMissesUnavailable, bidBuddyMissesLoading,
    mixedMissedMeetingContacts, recentMissedMeetingEvidence, bidBuddyContacts, bidBuddyPausedCompanyIds]);

  // Deep-link from the dashboard alert: /dialer?category=missed_meetings|follow_ups_due
  const searchParams = useSearchParams();
  const appliedCategoryParam = useRef(false);
  useEffect(() => {
    if (appliedCategoryParam.current) return;
    const category = searchParams.get("category");
    if (category === "missed_meetings" || category === "follow_ups_due" || category === "commercial_plumbers" || category === "commercial_bid_buddy" || category === "ghl_home_services" || category === "money_makers_ghl" || category === "real_money_getters") {
      setFilterMode(category);
      appliedCategoryParam.current = true;
    }
  }, [searchParams]);

  // Fetch companies for company filter
  const { data: companies, isLoading: loadingCompanies } = useCompanies({});

  // Compute set of paused company IDs (companies removed from dialer pool)
  const pausedCompanyIds = useMemo(() => {
    if (!companies) return new Set<string>();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return new Set(
      companies
        .filter(c => {
          if (!c.dialer_paused_until) return false;
          const pauseDate = new Date(c.dialer_paused_until);
          return pauseDate > today; // Still paused
        })
        .map(c => c.id)
    );
  }, [companies]);

  // Build a map of company ID -> company for timezone lookups
  const companiesById = useMemo(() => {
    if (!companies) return new Map<string, { timezone?: string | null }>();
    return new Map(companies.map(c => [c.id, { timezone: c.timezone }]));
  }, [companies]);

  // Re-apply pause filters to active queue when pause status changes
  // This ensures "Remove from Dialer Pool" takes immediate effect
  useEffect(() => {
    if (queue.length === 0) return;
    
    // Build a set of paused contact IDs from allContacts data
    const pausedContactIds = new Set<string>();
    if (allContacts) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      for (const c of allContacts) {
        if (c.dialer_status === "paused" && c.dialer_paused_until) {
          const pauseDate = new Date(c.dialer_paused_until);
          if (pauseDate > today) {
            pausedContactIds.add(c.id);
          }
        }
      }
    }
    
    // Prune contacts that are now paused (either directly or via company)
    pruneQueue((contact) => {
      // Contact is directly paused
      if (pausedContactIds.has(contact.id)) {
        return true;
      }
      // Contact's company is paused
      if (contact.company_id && pausedCompanyIds.has(contact.company_id)) {
        return true;
      }
      return false;
    });
  }, [pausedCompanyIds, allContacts, queue.length, pruneQueue]);

  // Re-check persisted BidBuddy queue members against fresh records after edits/resume.
  useEffect(() => {
    if (sessionCategory !== "commercial_bid_buddy" || !bidBuddyContacts || !bidBuddyPausedCompanies || bidBuddyError || bidBuddyPausesError) return;
    const latest = new Map(bidBuddyContacts.map(c => [c.id, c]));
    pruneQueue(contact => {
      if (!contact.tags?.includes("commercial_bid_buddy")) return false;
      const current = latest.get(contact.id);
      return !current || !isBidBuddyCallable(current, bidBuddyPausedCompanyIds);
    });
  }, [sessionCategory, bidBuddyContacts, bidBuddyPausedCompanies, bidBuddyPausedCompanyIds, bidBuddyError, bidBuddyPausesError, queue.length, pruneQueue]);

  const { data: colleagues } = useCompanyColleagues(
    currentContact?.id || "",
    currentContact?.company_id
  );

  // Bloat detection and capacity status
  const { bloatStatus, capacityStatus, refresh: refreshBloatStatus } = useBloatStatus();
  const [showBloatDialog, setShowBloatDialog] = useState(false);
  const [isBackfilling, setIsBackfilling] = useState(false);

  // Initialize call timer
  useCallTimer();

  // Autosave dialer state (debounced)
  const { isSaving } = useDialerAutosave(userId);
  
  // Hydrate from saved draft when switching contacts
  useHydrateDraft(userId);
  
  // Keyboard shortcut handlers
  const selectedPhone = getSelectedPhone();
  
  const handleDial = useCallback(() => {
    if (!selectedPhone) {
      toast.error("No phone number available");
      return;
    }
    const win = window.open(
      googleVoiceDialUrl(selectedPhone),
      "googleVoice",
      "width=400,height=600,left=100,top=100"
    );
    if (!win) {
      toast.error("Pop-up blocked — allow pop-ups for this site so Google Voice can dial.");
      return;
    }
    startCall();
    toast.success(`Calling ${selectedPhoneType === "mobile" ? "mobile" : "office"}! Timer started.`);
  }, [selectedPhone, selectedPhoneType, startCall]);

  const handleEndCall = useCallback(() => {
    endCall();
    toast.info("Call ended. Select an outcome (1-5).");
  }, [endCall]);

  const handleSkip = useCallback(async () => {
    if (!currentContact) {
      skipContact();
      return;
    }
    try {
      await logCall.mutateAsync({
        call: {
          user_id: userId,
          contact_id: currentContact.id,
          company_id: currentContact.company_id || null,
          session_id: sessionDbId || undefined,
          started_at: new Date().toISOString(),
          ended_at: new Date().toISOString(),
          duration_seconds: 0,
          outcome: "skipped",
          phone_used: selectedPhoneType,
        },
      });
      toast.info("Contact skipped");
      nextContact();
    } catch (error) {
      console.error("Failed to log skip:", error);
      skipContact();
    }
  }, [currentContact, userId, selectedPhoneType, sessionDbId, logCall, nextContact, skipContact]);

  const handleSaveAndNext = useCallback(async () => {
    if (!currentContact || !outcome) {
      if (!outcome) toast.error("Select an outcome (1-5)");
      return;
    }
    try {
      await logCall.mutateAsync({
        call: {
          user_id: userId,
          contact_id: currentContact.id,
          company_id: currentContact.company_id || null,
          session_id: sessionDbId || undefined,
          started_at: new Date(Date.now() - callDuration * 1000).toISOString(),
          ended_at: new Date().toISOString(),
          duration_seconds: callDuration,
          outcome,
          disposition: disposition || undefined,
          phone_used: selectedPhoneType,
          notes: notes || undefined,
          confirmed_budget: confirmedBudget,
          confirmed_authority: confirmedAuthority,
          confirmed_need: confirmedNeed,
          confirmed_timeline: confirmedTimeline,
          timestamped_notes: timestampedNotes.length > 0 ? timestampedNotes : undefined,
        },
      });
      const positiveDisposition = disposition === "meeting" || disposition === "interested_follow_up" || disposition?.includes("interested");
      const newStage =
        outcome === "connected" && positiveDisposition
          ? "qualified"
          : (currentContact.stage === "fresh" || !currentContact.stage ? "contacted" : currentContact.stage);
      await updateContact.mutateAsync({
        id: currentContact.id,
        updates: {
          has_budget: confirmedBudget,
          is_authority: confirmedAuthority,
          has_need: confirmedNeed,
          has_timeline: confirmedTimeline,
          stage: newStage,
        },
      });
      toast.success("Call saved!");
      nextContact();
    } catch (error: any) {
      toast.error(error.message || "Failed to save call");
    }
  }, [currentContact, outcome, disposition, callDuration, notes, selectedPhoneType, sessionDbId, confirmedBudget, confirmedAuthority, confirmedNeed, confirmedTimeline, timestampedNotes, userId, logCall, updateContact, nextContact]);

  const handleFocusNotes = useCallback(() => {
    // Focus the notes input in NotesAndTasks
    const notesInput = document.querySelector('textarea[placeholder*="Add note"]') as HTMLTextAreaElement;
    if (notesInput) {
      notesInput.focus();
    }
  }, []);

  // Handle backfill of unscheduled contacts
  const handleBackfill = useCallback(async () => {
    setIsBackfilling(true);
    try {
      const response = await fetch("/api/dialer/backfill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ includeOverdue: true }),
      });
      
      if (!response.ok) {
        throw new Error("Failed to run backfill");
      }
      
      const result = await response.json();
      toast.success(`Distributed ${result.scheduled} contacts across ${result.distribution.length} business days`);
      refreshBloatStatus();
    } catch (error: any) {
      console.error("Backfill error:", error);
      toast.error(error.message || "Failed to distribute contacts");
    } finally {
      setIsBackfilling(false);
    }
  }, [refreshBloatStatus]);

  const handleOutcome = useCallback((newOutcome: string) => {
    setOutcome(newOutcome);
    
    if (newOutcome === "connected") {
      // Open pickup disposition popup for connected calls
      useDialerStore.getState().openPickupDialog();
    } else {
      toast.success(`Outcome: ${newOutcome.replace("_", " ")}`);
    }
  }, [setOutcome]);

  // Block advancing without logging when call ended but outcome not yet saved
  const callEndedAwaitingOutcome = !isCallActive && callDuration > 0;

  // Wire up keyboard shortcuts (only when session is active)
  useDialerShortcuts({
    onDial: handleDial,
    onEndCall: handleEndCall,
    onSkip: handleSkip,
    onSaveAndNext: handleSaveAndNext,
    onFocusNotes: handleFocusNotes,
    onOutcome: handleOutcome,
    onPrevious: previousContact,
    onNext: () => {
      if (callEndedAwaitingOutcome) {
        toast.info("Select an outcome below to save and continue");
        return;
      }
      nextContact();
    },
    isCallActive,
    canSave: !!outcome,
  });

  // Calculate counts per stage (memoized — one pass over allContacts, not on
  // every render of the dialer).
  const stageCounts = useMemo(() => {
    const acc = {} as Record<string, { total: number; withPhone: number }>;
    for (const stage of STAGES) acc[stage.value] = { total: 0, withPhone: 0 };
    for (const c of allContacts ?? []) {
      const bucket = acc[c.stage];
      if (!bucket) continue;
      bucket.total++;
      if (c.phone || c.mobile) bucket.withPhone++;
    }
    return acc;
  }, [allContacts]);

  // Counts for the two category queues (respect the require-phone toggle)
  const categoryCounts = useMemo(() => {
    const count = (contacts: Contact[] | undefined) => {
      const list = contacts ?? [];
      return requirePhone ? list.filter((c) => c.phone || c.mobile).length : list.length;
    };
    return {
      missed_meetings: count(missedMeetingContacts),
      follow_ups_due: count(followUpsDue),
      commercial_plumbers: count(commercialPlumbers),
      commercial_bid_buddy: count(callableBidBuddy),
      ghl_home_services: count(callableGhl),
      money_makers_ghl: count(callableMoney),
      real_money_getters: count(realMoneyPool),
    };
  }, [missedMeetingContacts, followUpsDue, commercialPlumbers, callableBidBuddy, callableGhl, callableMoney, callableRealMoney, realMoneyPool, requirePhone]);

  // Calculate counts per timezone group (memoized — this iterates the whole
  // source list and does per-contact timezone work, so it must not run every render).
  const timezoneCounts = useMemo(() => {
    const tzSource =
      filterMode === "missed_meetings"
        ? missedMeetingContacts
        : filterMode === "follow_ups_due"
        ? followUpsDue
        : filterMode === "commercial_plumbers"
        ? commercialPlumbers
        : filterMode === "real_money_getters"
        ? realMoneyPool
        : filterMode === "money_makers_ghl"
        ? callableMoney
        : filterMode === "ghl_home_services"
        ? callableGhl
        : filterMode === "commercial_bid_buddy"
        ? callableBidBuddy
        : allContacts;
    if (!tzSource) return {} as Record<TimezoneGroup, { count: number; status: BusinessHourStatus }>;

    let baseFiltered = tzSource;
    if (filterMode === "real_money_getters" && noWebsiteOnly) {
      baseFiltered = baseFiltered.filter(c => c.tags?.includes("google_no_website_listed"));
    }
    if (filterMode === "stage") {
      baseFiltered = baseFiltered.filter(c => selectedStages.includes(c.stage || "fresh"));
    } else if (filterMode === "company" && selectedCompanyId) {
      baseFiltered = baseFiltered.filter(c => c.company_id === selectedCompanyId);
    }
    if (requirePhone) {
      baseFiltered = baseFiltered.filter(c => c.phone || c.mobile);
    }
    // Honor the employee-size filter so the timezone counts reflect it too.
    if (empMin !== "" || empMax !== "") {
      const lo = empMin === "" ? 0 : Number(empMin);
      const hi = empMax === "" ? Infinity : Number(empMax);
      baseFiltered = baseFiltered.filter(c => {
        const n = (c as { employee_count?: number | null }).employee_count;
        return typeof n === "number" && n >= lo && n <= hi;
      });
    }

    return TIMEZONE_GROUPS.reduce((acc, group) => {
      const groupContacts = baseFiltered.filter(c => {
        const company = c.company_id ? companiesById.get(c.company_id) : null;
        const tz = getContactTimezone(c, company);
        return getTimezoneGroup(tz) === group;
      });
      const representativeTz = group !== "unknown" ? getRepresentativeTimezone(group) : null;
      acc[group] = {
        count: groupContacts.length,
        status: getBusinessHourStatus(representativeTz),
      };
      return acc;
    }, {} as Record<TimezoneGroup, { count: number; status: BusinessHourStatus }>);
  }, [filterMode, noWebsiteOnly, missedMeetingContacts, followUpsDue, commercialPlumbers, callableBidBuddy, callableGhl, callableMoney, callableRealMoney, realMoneyPool, allContacts, selectedStages, selectedCompanyId, requirePhone, empMin, empMax, companiesById]);

  // Maximum call attempts before contact is exhausted
  const MAX_CALL_ATTEMPTS = 10;

  // Get filtered contacts based on current selection
  const getFilteredContacts = (): Contact[] => {
    const isCategory = CATEGORY_MODES.includes(filterMode);

    // Pick the source list. Category queues come from their own (pool-agnostic)
    // queries; stage/company/all use the in-pool contact list.
    const source =
      filterMode === "missed_meetings"
        ? missedMeetingContacts
        : filterMode === "follow_ups_due"
        ? followUpsDue
        : filterMode === "commercial_plumbers"
        ? commercialPlumbers
        : filterMode === "real_money_getters"
        ? callableRealMoney
        : filterMode === "money_makers_ghl"
        ? callableMoney
        : filterMode === "ghl_home_services"
        ? callableGhl
        : filterMode === "commercial_bid_buddy"
        ? callableBidBuddy
        : allContacts;
    if (!source) return [];

    let filtered = source;
    if (filterMode === "real_money_getters" && noWebsiteOnly) {
      filtered = filtered.filter(c => c.tags?.includes("google_no_website_listed"));
    }

    // HARD FILTER: Same-day recall prevention
    // Contacts called today are never served again today, regardless of cadence mode
    if (filterMode !== "real_money_getters" && contactsCalledToday && contactsCalledToday.size > 0) {
      filtered = filtered.filter(c => !contactsCalledToday.has(c.id));
    }

    // Apply base filters (stage, company, all)
    if (filterMode === "stage") {
      filtered = filtered.filter(c => selectedStages.includes(c.stage || "fresh"));
    } else if (filterMode === "company" && selectedCompanyId) {
      filtered = filtered.filter(c => c.company_id === selectedCompanyId);
    }

    // Require phone number
    if (requirePhone) {
      filtered = filtered.filter(c => c.phone || c.mobile);
    }

    // Employee-count filter (min/max). Applies in every mode. Contacts with no
    // employee_count are excluded only when a bound is set.
    if (empMin !== "" || empMax !== "") {
      const lo = empMin === "" ? 0 : Number(empMin);
      const hi = empMax === "" ? Infinity : Number(empMax);
      filtered = filtered.filter(c => {
        const n = (c as { employee_count?: number | null }).employee_count;
        return typeof n === "number" && n >= lo && n <= hi;
      });
    }

    // Apply timezone filtering (unless "all" is selected)
    if (!selectedTimezones.includes("all")) {
      filtered = filtered.filter(c => {
        const company = c.company_id ? companiesById.get(c.company_id) : null;
        const tz = getContactTimezone(c, company);
        const group = getTimezoneGroup(tz);
        return selectedTimezones.includes(group);
      });
    }

    // Category queues are explicit, human-curated lists: skip the auto-dialer
    // pool/cadence eligibility filters entirely. Sort AAA first, then by the
    // most-overdue follow-up date, then group by company.
    if (filterMode === "ghl_home_services" || filterMode === "money_makers_ghl" || filterMode === "real_money_getters") {
      return [...filtered].sort(compareGhlContacts);
    }
    if (filterMode === "commercial_bid_buddy") {
      return [...filtered].sort(compareBidBuddyContacts);
    }
    if (isCategory) {
      return [...filtered].sort((a, b) => {
        if (a.is_aaa && !b.is_aaa) return -1;
        if (!a.is_aaa && b.is_aaa) return 1;
        if (filterMode === "follow_ups_due") {
          const da = a.next_follow_up ? new Date(a.next_follow_up).getTime() : Infinity;
          const db = b.next_follow_up ? new Date(b.next_follow_up).getTime() : Infinity;
          if (da !== db) return da - db; // most overdue first
        }
        const byCompany = (a.company_id || "").localeCompare(b.company_id || "");
        if (byCompany !== 0) return byCompany;
        return a.id.localeCompare(b.id);
      });
    }

    // ALWAYS exclude contacts that are not eligible for dialing (regardless of cadence toggle)
    // This includes: paused, exhausted, converted, max attempts reached, and company-paused
    filtered = filtered.filter(c => {
      // Skip exhausted contacts (max attempts reached status)
      if (c.dialer_status === "exhausted" || c.dialer_status === "converted") {
        return false;
      }
      
      // Skip contacts with too many attempts
      if ((c.total_calls || 0) >= MAX_CALL_ATTEMPTS) {
        return false;
      }
      
      // Skip paused contacts (unless pause period has expired)
      if (c.dialer_status === "paused") {
        if (!isPauseExpired(c.dialer_paused_until)) {
          return false; // Still paused
        }
      }
      
      // Skip contacts whose company is paused
      if (c.company_id && pausedCompanyIds.has(c.company_id)) {
        return false;
      }
      
      return true;
    });

    // Apply cadence-based due date filtering ONLY when cadence is enabled
    if (enableCadence) {
      filtered = filtered.filter(c => {
        // Check if contact is due for a call (null = never called, always due)
        return isDueOrNew(c.next_call_date);
      });

      // Sort: AAA first, then due date, then group by company (same company back-to-back), then id
      filtered.sort((a, b) => {
        if (a.is_aaa && !b.is_aaa) return -1;
        if (!a.is_aaa && b.is_aaa) return 1;
        if (a.next_call_date && !b.next_call_date) return -1;
        if (!a.next_call_date && b.next_call_date) return 1;
        if (a.next_call_date && b.next_call_date) {
          const byDate = new Date(a.next_call_date).getTime() - new Date(b.next_call_date).getTime();
          if (byDate !== 0) return byDate;
        }
        const byCompany = (a.company_id || "").localeCompare(b.company_id || "");
        if (byCompany !== 0) return byCompany;
        return a.id.localeCompare(b.id);
      });
    } else {
      // Even without cadence: AAA first, then group by company, then id
      filtered.sort((a, b) => {
        if (a.is_aaa && !b.is_aaa) return -1;
        if (!a.is_aaa && b.is_aaa) return 1;
        const byCompany = (a.company_id || "").localeCompare(b.company_id || "");
        if (byCompany !== 0) return byCompany;
        return a.id.localeCompare(b.id);
      });
    }
    
    return filtered;
  };

  // Memoized: filtering + sorting up to ~4,000 contacts must not run on every
  // render (e.g. while typing a note). Only recompute when an input changes.
  // (getFilteredContacts is a closure over these values.)
  const filteredContacts = useMemo(
    () => getFilteredContacts(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      allContacts, missedMeetingContacts, followUpsDue, commercialPlumbers, callableBidBuddy, callableGhl, callableMoney, callableRealMoney, filterMode, selectedStages,
      selectedCompanyId, requirePhone, enableCadence, selectedTimezones, noWebsiteOnly,
      empMin, empMax, contactsCalledToday, pausedCompanyIds, companiesById,
    ]
  );
  const contactsReadyToCall = filteredContacts.length;

  const handleStageToggle = (stageValue: string) => {
    setSelectedStages(prev => {
      if (prev.includes(stageValue)) {
        // Don't allow deselecting all stages
        if (prev.length === 1) return prev;
        return prev.filter(s => s !== stageValue);
      }
      return [...prev, stageValue];
    });
  };

  const handleTimezoneToggle = (timezone: string) => {
    setSelectedTimezones(prev => {
      // If clicking "all", select only "all"
      if (timezone === "all") {
        return ["all"];
      }
      
      // If "all" was selected, switch to just this timezone
      if (prev.includes("all")) {
        return [timezone];
      }
      
      // Toggle the timezone
      if (prev.includes(timezone)) {
        // Don't allow deselecting all timezones - switch to "all"
        if (prev.length === 1) return ["all"];
        return prev.filter(t => t !== timezone);
      }
      
      // Check if selecting this timezone means all are selected
      const newSelection = [...prev, timezone];
      const allGroups = TIMEZONE_GROUPS;
      if (allGroups.every(g => newSelection.includes(g))) {
        return ["all"]; // All selected, switch to "all"
      }
      
      return newSelection;
    });
  };

  const handleStartSession = async () => {
    if (filteredContacts.length === 0) {
      toast.error("No contacts match your filters. Adjust your selection.");
      return;
    }

    // Dedupe by contact id so the same person never appears 2–3x in one session
    const seenIds = new Set<string>();
    const dedupedContacts = filteredContacts.filter((c) => {
      if (seenIds.has(c.id)) return false;
      seenIds.add(c.id);
      return true;
    });

    try {
      // Create explicit database session first
      const session = await createSession.mutateAsync({
        started_at: new Date().toISOString(),
        total_calls: 0,
        connected_calls: 0,
        meetings_booked: 0,
        voicemails: 0,
        skipped: 0,
        no_answers: 0,
        gatekeepers: 0,
        wrong_numbers: 0,
        ai_screener: 0,
        total_talk_time_seconds: 0,
      });

      // Start session in store with the database session ID
      startSession(dedupedContacts, session.id, filterMode);
      toast.success(`Starting session with ${dedupedContacts.length} contacts`);
    } catch (error) {
      console.error("Failed to create session:", error);
      // Fall back to starting session without database tracking
      startSession(dedupedContacts, undefined, filterMode);
      toast.success(`Starting session with ${dedupedContacts.length} contacts`);
    }
  };

  const isLoading = loadingContacts || loadingCompanies || loadingCalledToday;

  if (isLoading) {
    return (
      <div className="h-full p-6 space-y-4">
        <Skeleton className="h-14 w-full" />
        <div className="flex gap-4 h-[calc(100%-5rem)]">
          <Skeleton className="w-64 h-full" />
          <Skeleton className="flex-1 h-full" />
          <Skeleton className="w-80 h-full" />
        </div>
      </div>
    );
  }

  // Session Setup Screen (also shows when session is paused)
  if (!isActive || isViewingHome) {
    return (
      <div className="h-full overflow-auto bg-gradient-to-br from-background to-muted/30">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
          {/* Header */}
          <div className="text-center mb-10">
            <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-primary/10 ring-8 ring-primary/5">
              <Phone className="h-10 w-10 text-primary" />
            </div>
            <h1 className="text-3xl font-bold mb-2 tracking-tight">Power Dialer</h1>
            <p className="text-muted-foreground text-lg">
              {isActive && isViewingHome 
                ? "Session paused — resume or start a new one"
                : "Configure your calling session"}
            </p>
          </div>

          {/* Capacity Status */}
          {bloatStatus && (
            <div className="mb-6">
              {bloatStatus.isBloated ? (
                <Card className="border-amber-500/50 bg-amber-500/10">
                  <CardContent className="pt-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-500/20">
                          <AlertTriangle className="h-5 w-5 text-amber-600" />
                        </div>
                        <div>
                          <p className="font-medium text-amber-700 dark:text-amber-400">
                            Queue Bloated: {bloatStatus.dueToday} due today
                          </p>
                          <p className="text-sm text-muted-foreground">
                            Target: {bloatStatus.target} · Overage: +{bloatStatus.overage}
                          </p>
                        </div>
                      </div>
                      <Button 
                        variant="outline" 
                        className="border-amber-500/50 text-amber-700 hover:bg-amber-500/10"
                        onClick={() => setShowBloatDialog(true)}
                      >
                        Fix Bloat
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <Card className="border-green-500/30 bg-green-500/5">
                  <CardContent className="py-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-sm">
                        <CheckCircle2 className="h-4 w-4 text-green-600" />
                        <span className="text-muted-foreground">Due today:</span>
                        <span className={cn(
                          "font-semibold",
                          bloatStatus.dueToday > bloatStatus.target * 0.9 
                            ? "text-amber-600" 
                            : "text-green-600"
                        )}>
                          {bloatStatus.dueToday}
                        </span>
                        <span className="text-muted-foreground">/ {bloatStatus.target}</span>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-muted-foreground">
                        <span>New: {bloatStatus.newCount}</span>
                        <span>Follow-ups: {bloatStatus.followUpCount}</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {/* Backfill Unscheduled Contacts Card */}
          {capacityStatus && capacityStatus.unscheduled.total > 0 && (
            <Card className="mb-6 border-blue-500/30 bg-blue-500/5">
              <CardContent className="py-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-500/20">
                      <Calendar className="h-5 w-5 text-blue-600" />
                    </div>
                    <div>
                      <p className="font-medium text-blue-700 dark:text-blue-400">
                        {capacityStatus.unscheduled.total} contacts not scheduled
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Distribute across business days to maintain ~600/day
                      </p>
                    </div>
                  </div>
                  <Button 
                    variant="outline" 
                    className="border-blue-500/50 text-blue-700 hover:bg-blue-500/10"
                    onClick={handleBackfill}
                    disabled={isBackfilling}
                  >
                    {isBackfilling ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Distributing...
                      </>
                    ) : (
                      "Distribute to Cadence"
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Unreachable Contacts Recommendation Card */}
          {capacityStatus && capacityStatus.unreachableToday.percentage > 20 && (
            <Card className="mb-6 border-amber-500/30 bg-amber-500/5">
              <CardContent className="py-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-500/20">
                      <PhoneOff className="h-5 w-5 text-amber-600" />
                    </div>
                    <div>
                      <p className="font-medium text-amber-700 dark:text-amber-400">
                        {capacityStatus.unreachableToday.count} unreachable contacts due today
                      </p>
                      <p className="text-sm text-muted-foreground">
                        Consider throttling or removing contacts with 6+ failed attempts
                      </p>
                    </div>
                  </div>
                  <Button 
                    variant="outline" 
                    className="border-amber-500/50 text-amber-700 hover:bg-amber-500/10"
                    onClick={() => setShowBloatDialog(true)}
                  >
                    Review
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Filter Options */}
          <Card className="mb-6">
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Filter className="h-5 w-5" />
                Select Contacts to Call
              </CardTitle>
              <CardDescription>
                Choose which contacts to include in this session
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Priority queues — Commercial Plumbers, Missed Meetings & Follow-ups Due */}
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setFilterMode("real_money_getters")}
                  disabled={loadingRealMoney || loadingGhlPauses || !!realMoneyError || !!ghlPausesError}
                  className={cn(
                    "w-full flex items-center justify-between gap-2 p-4 rounded-lg border-2 text-left transition-all disabled:opacity-50",
                    filterMode === "real_money_getters"
                      ? "border-emerald-500 bg-emerald-500/10"
                      : "border-emerald-500/40 hover:border-emerald-500 bg-emerald-500/5"
                  )}
                >
                  <div className="flex flex-col">
                    <span className="font-semibold">REAL MONEY GETTERS</span>
                    <span className="text-xs text-muted-foreground">
                      {realMoneyError || ghlPausesError ? "Unable to load contacts — refresh to retry" : `${realMoneyContacts?.length ?? 0} total · ${realMoneyPool.length} active · no automatic scheduling`}
                    </span>
                  </div>
                  <Badge className="bg-emerald-500 text-white">
                    {loadingRealMoney || loadingGhlPauses ? "Loading…" : realMoneyError || ghlPausesError ? "Unavailable" : categoryCounts.real_money_getters}
                  </Badge>
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode("money_makers_ghl")}
                  disabled={loadingMoney || loadingGhlPauses || !!moneyError || !!ghlPausesError}
                  className={cn(
                    "w-full flex items-center justify-between gap-2 p-4 rounded-lg border-2 text-left transition-all disabled:opacity-50",
                    filterMode === "money_makers_ghl"
                      ? "border-amber-500 bg-amber-500/10"
                      : "border-amber-500/40 hover:border-amber-500 bg-amber-500/5"
                  )}
                >
                  <div className="flex flex-col">
                    <span className="font-semibold">Money Makers GHL</span>
                    <span className="text-xs text-muted-foreground">
                      {moneyError || ghlPausesError ? "Unable to load contacts — refresh to retry" : "Apollo owner contacts · includes existing CRM matches"}
                    </span>
                  </div>
                  <Badge className="bg-amber-500 text-white">
                    {loadingMoney || loadingGhlPauses ? "Loading…" : moneyError || ghlPausesError ? "Unavailable" : categoryCounts.money_makers_ghl}
                  </Badge>
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode("ghl_home_services")}
                  disabled={loadingGhl || loadingGhlPauses || !!ghlError || !!ghlPausesError}
                  className={cn(
                    "w-full flex items-center justify-between gap-2 p-4 rounded-lg border-2 text-left transition-all disabled:opacity-50",
                    filterMode === "ghl_home_services"
                      ? "border-violet-500 bg-violet-500/10"
                      : "border-violet-500/40 hover:border-violet-500 bg-violet-500/5"
                  )}
                >
                  <div className="flex flex-col">
                    <span className="font-semibold">GHL Home Services</span>
                    <span className="text-xs text-muted-foreground">
                      {ghlError || ghlPausesError ? "Unable to load contacts — refresh to retry" : "Reviewed first · expanded small-contractor list · includes unverified prospects"}
                    </span>
                  </div>
                  <Badge className="bg-violet-500 text-white">
                    {loadingGhl || loadingGhlPauses ? "Loading…" : ghlError || ghlPausesError ? "Unavailable" : categoryCounts.ghl_home_services}
                  </Badge>
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode("commercial_bid_buddy")}
                  disabled={loadingBidBuddy || loadingBidBuddyPauses || !!bidBuddyError || !!bidBuddyPausesError}
                  className={cn(
                    "w-full flex items-center justify-between gap-2 p-4 rounded-lg border-2 text-left transition-all disabled:opacity-50",
                    filterMode === "commercial_bid_buddy"
                      ? "border-emerald-500 bg-emerald-500/10"
                      : "border-emerald-500/40 hover:border-emerald-500 bg-emerald-500/5"
                  )}
                >
                  <div className="flex flex-col">
                    <span className="font-semibold">Commercial BidBuddy</span>
                    <span className="text-xs text-muted-foreground">
                      {bidBuddyError || bidBuddyPausesError ? "Unable to load contacts — refresh to retry" : "Starred first · active prospects only"}
                    </span>
                  </div>
                  <Badge className="bg-emerald-500 text-white">
                    {loadingBidBuddy || loadingBidBuddyPauses ? "Loading…" : bidBuddyError || bidBuddyPausesError ? "Unavailable" : categoryCounts.commercial_bid_buddy}
                  </Badge>
                </button>
                {/* Commercial Plumbers — top-priority segment */}
                <button
                  type="button"
                  onClick={() => setFilterMode("commercial_plumbers")}
                  className={cn(
                    "w-full flex items-center justify-between gap-2 p-4 rounded-lg border-2 text-left transition-all",
                    filterMode === "commercial_plumbers"
                      ? "border-blue-500 bg-blue-500/10"
                      : "border-blue-500/40 hover:border-blue-500 bg-blue-500/5"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-lg bg-blue-500/15 flex items-center justify-center shrink-0">
                      <Wrench className="h-5 w-5 text-blue-500" />
                    </div>
                    <div className="flex flex-col">
                      <span className="font-semibold">Commercial Plumbers</span>
                      <span className="text-xs text-muted-foreground">Top-priority list · segment by timezone &amp; size</span>
                    </div>
                  </div>
                  <Badge className="bg-blue-500 hover:bg-blue-500 text-white">
                    {categoryCounts.commercial_plumbers}
                  </Badge>
                </button>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setFilterMode("missed_meetings")}
                  className={cn(
                    "flex items-center justify-between gap-2 p-4 rounded-lg border-2 text-left transition-all",
                    filterMode === "missed_meetings"
                      ? "border-amber-500 bg-amber-500/10"
                      : "border-border hover:border-amber-500/50"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <AlertTriangle className="h-6 w-6 text-amber-500" />
                    <div className="flex flex-col">
                      <span className="font-medium">Missed Meetings</span>
                      <span className="text-xs text-muted-foreground">No-shows to win back</span>
                    </div>
                  </div>
                  <Badge variant="secondary" className="text-xs">
                    {categoryCounts.missed_meetings}
                  </Badge>
                </button>

                <button
                  type="button"
                  onClick={() => setFilterMode("follow_ups_due")}
                  className={cn(
                    "flex items-center justify-between gap-2 p-4 rounded-lg border-2 text-left transition-all",
                    filterMode === "follow_ups_due"
                      ? "border-primary bg-primary/10"
                      : "border-border hover:border-primary/50"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <Clock className="h-6 w-6 text-primary" />
                    <div className="flex flex-col">
                      <span className="font-medium">Follow-ups Due</span>
                      <span className="text-xs text-muted-foreground">They asked you to call</span>
                    </div>
                  </div>
                  <Badge variant="secondary" className="text-xs">
                    {categoryCounts.follow_ups_due}
                  </Badge>
                </button>
              </div>
              </div>

              {filterMode === "commercial_bid_buddy" && (
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <Checkbox
                    id="bidbuddy-starred-only"
                    checked={bidBuddyStarredOnly}
                    onCheckedChange={(checked) => setBidBuddyStarredOnly(checked === true)}
                  />
                  <div>
                    <Label htmlFor="bidbuddy-starred-only" className="font-medium">Starred only</Label>
                    <p className="text-xs text-muted-foreground">
                      Only call starred Commercial BidBuddy contacts. When off, starred contacts still come first.
                    </p>
                  </div>
                </div>
              )}

              {filterMode === "missed_meetings" && (
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <Checkbox
                    id="bidbuddy-missed-only"
                    checked={bidBuddyMissesOnly}
                    onCheckedChange={(checked) => setBidBuddyMissesOnly(checked === true)}
                  />
                  <div>
                    <Label htmlFor="bidbuddy-missed-only" className="font-medium">BidBuddy only</Label>
                    <p className="text-xs text-muted-foreground">Only missed BidBuddy meetings from the last 45 days</p>
                    {bidBuddyMissesOnly && (
                      <p className="text-xs text-muted-foreground" aria-live="polite">
                        {bidBuddyMissesUnavailable ? "Could not load BidBuddy missed meetings." :
                          bidBuddyMissesLoading ? "Loading BidBuddy missed meetings…" :
                          `${contactsReadyToCall} ready to call with these filters`}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Filter Mode Selection */}
              <RadioGroup
                value={CATEGORY_MODES.includes(filterMode) ? "" : filterMode}
                onValueChange={(v) => setFilterMode(v as FilterMode)}
                className="grid grid-cols-1 sm:grid-cols-3 gap-3"
              >
                <Label
                  htmlFor="filter-stage"
                  className={cn(
                    "flex flex-col items-center gap-2 p-4 rounded-lg border-2 cursor-pointer transition-all",
                    filterMode === "stage" 
                      ? "border-primary bg-primary/5" 
                      : "border-border hover:border-primary/50"
                  )}
                >
                  <RadioGroupItem value="stage" id="filter-stage" className="sr-only" />
                  <Users className="h-6 w-6" />
                  <span className="font-medium">By Stage</span>
                  <span className="text-xs text-muted-foreground text-center">
                    Filter by pipeline stage
                  </span>
                </Label>

                <Label
                  htmlFor="filter-company"
                  className={cn(
                    "flex flex-col items-center gap-2 p-4 rounded-lg border-2 cursor-pointer transition-all",
                    filterMode === "company" 
                      ? "border-primary bg-primary/5" 
                      : "border-border hover:border-primary/50"
                  )}
                >
                  <RadioGroupItem value="company" id="filter-company" className="sr-only" />
                  <Building2 className="h-6 w-6" />
                  <span className="font-medium">By Company</span>
                  <span className="text-xs text-muted-foreground text-center">
                    Call all contacts at one company
                  </span>
                </Label>

                <Label
                  htmlFor="filter-all"
                  className={cn(
                    "flex flex-col items-center gap-2 p-4 rounded-lg border-2 cursor-pointer transition-all",
                    filterMode === "all" 
                      ? "border-primary bg-primary/5" 
                      : "border-border hover:border-primary/50"
                  )}
                >
                  <RadioGroupItem value="all" id="filter-all" className="sr-only" />
                  <Zap className="h-6 w-6" />
                  <span className="font-medium">All Contacts</span>
                  <span className="text-xs text-muted-foreground text-center">
                    Include everyone
                  </span>
                </Label>
              </RadioGroup>

              {/* Stage Selection (when filter mode is "stage") */}
              {filterMode === "stage" && (
                <div className="space-y-3">
                  <Label className="text-sm font-medium">Select Stages</Label>
                  <div className="grid grid-cols-2 gap-2">
                    {STAGES.map((stage) => {
                      const count = stageCounts[stage.value];
                      const isSelected = selectedStages.includes(stage.value);
                      return (
                        <button
                          key={stage.value}
                          onClick={() => handleStageToggle(stage.value)}
                          className={cn(
                            "flex items-center justify-between p-3 rounded-lg border transition-all text-left",
                            isSelected 
                              ? "border-primary bg-primary/5" 
                              : "border-border hover:border-primary/30"
                          )}
                        >
                          <div className="flex items-center gap-3">
                            <div className={cn("h-3 w-3 rounded-full", stage.color)} />
                            <span className="font-medium">{stage.label}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge variant="secondary" className="text-xs">
                              {requirePhone ? count?.withPhone : count?.total} 
                            </Badge>
                            {isSelected && (
                              <CheckCircle2 className="h-4 w-4 text-primary" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Company Selection (when filter mode is "company") */}
              {filterMode === "company" && (
                <div className="space-y-3">
                  <Label className="text-sm font-medium">Select Company</Label>
                  <Select value={selectedCompanyId} onValueChange={setSelectedCompanyId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Choose a company" />
                    </SelectTrigger>
                    <SelectContent>
                      {companies?.map((company) => (
                        <SelectItem key={company.id} value={company.id}>
                          <div className="flex items-center gap-2">
                            <Building2 className="h-4 w-4 text-muted-foreground" />
                            <span>{company.name}</span>
                            <Badge variant="secondary" className="text-xs ml-2">
                              {company.contact_count} contacts
                            </Badge>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {!selectedCompanyId && (
                    <p className="text-sm text-muted-foreground">
                      Select a company to see its contacts
                    </p>
                  )}
                </div>
              )}

              {/* Require Phone Toggle */}
              <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/30">
                <div className="flex items-center gap-3">
                  <Phone className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="font-medium text-sm">Only contacts with phone numbers</p>
                    <p className="text-xs text-muted-foreground">
                      Skip contacts without callable numbers
                    </p>
                  </div>
                </div>
                <Checkbox
                  checked={requirePhone}
                  onCheckedChange={(checked) => setRequirePhone(!!checked)}
                />
              </div>

              {/* Employee-count filter */}
              <div className="p-3 rounded-lg border bg-muted/30 space-y-2">
                <div className="flex items-center gap-3">
                  <Users className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="font-medium text-sm">Company size (employees)</p>
                    <p className="text-xs text-muted-foreground">
                      Only call companies in this size range. Leave blank for any.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    type="number"
                    min={0}
                    placeholder="Min"
                    value={empMin}
                    onChange={(e) => setEmpMin(e.target.value)}
                    className="h-9 w-20 rounded-md border border-input bg-background px-2 text-sm"
                  />
                  <span className="text-muted-foreground text-sm">to</span>
                  <input
                    type="number"
                    min={0}
                    placeholder="Max"
                    value={empMax}
                    onChange={(e) => setEmpMax(e.target.value)}
                    className="h-9 w-20 rounded-md border border-input bg-background px-2 text-sm"
                  />
                  {[
                    { label: "5–50", lo: "5", hi: "50" },
                    { label: "1–10", lo: "1", hi: "10" },
                    { label: "11–50", lo: "11", hi: "50" },
                    { label: "51–200", lo: "51", hi: "200" },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => { setEmpMin(p.lo); setEmpMax(p.hi); }}
                      className={cn(
                        "px-2 py-1 text-xs rounded-md border transition-colors",
                        empMin === p.lo && empMax === p.hi
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background hover:bg-muted border-input"
                      )}
                    >
                      {p.label}
                    </button>
                  ))}
                  {(empMin !== "" || empMax !== "") && (
                    <button
                      type="button"
                      onClick={() => { setEmpMin(""); setEmpMax(""); }}
                      className="px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
                    >
                      clear
                    </button>
                  )}
                </div>
              </div>

              {filterMode === "real_money_getters" && (
                <div className="flex items-center justify-between gap-3 rounded-lg border bg-amber-500/5 p-3">
                  <div>
                    <Label htmlFor="no-website-only" className="text-sm font-medium">No website listed only</Label>
                    <p className="text-xs text-muted-foreground">Google listings without a website · works with your timezone filter</p>
                  </div>
                  <Checkbox id="no-website-only" checked={noWebsiteOnly} onCheckedChange={(checked) => setNoWebsiteOnly(checked === true)} />
                </div>
              )}

              {/* Cadence Filtering Toggle */}
              {filterMode === "real_money_getters" ? (
                <p className="text-sm text-muted-foreground">No automatic scheduling. Called contacts stay in this list unless their status removes them.</p>
              ) : <div className={cn(
                "flex items-center justify-between p-3 rounded-lg border transition-all",
                enableCadence 
                  ? "bg-emerald-500/5 border-emerald-500/30" 
                  : "bg-muted/30"
              )}>
                <div className="flex items-center gap-3">
                  <Zap className={cn(
                    "h-5 w-5",
                    enableCadence ? "text-emerald-500" : "text-muted-foreground"
                  )} />
                  <div>
                    <p className="font-medium text-sm">Enable Cadence Scheduling</p>
                    <p className="text-xs text-muted-foreground">
                      Only show contacts due for a call today (2-3 business days between calls)
                    </p>
                  </div>
                </div>
                <Checkbox
                  checked={enableCadence}
                  onCheckedChange={(checked) => setEnableCadence(!!checked)}
                />
              </div>}

              {/* Timezone Filter */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-medium">Filter by Timezone</Label>
                  <span className="text-xs text-muted-foreground">
                    {selectedTimezones.includes("all") ? "All timezones" : `${selectedTimezones.length} selected`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {/* All button */}
                  <button
                    onClick={() => handleTimezoneToggle("all")}
                    className={cn(
                      "px-3 py-1.5 text-sm rounded-lg border transition-all flex items-center gap-2",
                      selectedTimezones.includes("all")
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-muted/50 hover:bg-muted border-transparent"
                    )}
                  >
                    All
                  </button>
                  
                  {/* Timezone group buttons */}
                  {TIMEZONE_GROUPS.filter(g => g !== "unknown").map((group) => {
                    const { count, status } = timezoneCounts[group] || { count: 0, status: "bad" as BusinessHourStatus };
                    const isSelected = selectedTimezones.includes(group) || selectedTimezones.includes("all");
                    const tzLabel = getTimezoneGroupLabel(group);
                    const localTime = getLocalTimeShort(getRepresentativeTimezone(group));
                    
                    return (
                      <button
                        key={group}
                        onClick={() => handleTimezoneToggle(group)}
                        disabled={count === 0}
                        className={cn(
                          "px-3 py-1.5 text-sm rounded-lg border transition-all flex items-center gap-2",
                          isSelected && !selectedTimezones.includes("all")
                            ? "bg-primary text-primary-foreground border-primary"
                            : selectedTimezones.includes("all")
                            ? "bg-muted/70 border-muted-foreground/20"
                            : "bg-muted/50 hover:bg-muted border-transparent",
                          count === 0 && "opacity-50 cursor-not-allowed"
                        )}
                      >
                        <span className={cn(
                          "h-2 w-2 rounded-full shrink-0",
                          status === "good" && "bg-emerald-500",
                          status === "borderline" && "bg-amber-500",
                          status === "bad" && "bg-red-500"
                        )} />
                        <span>{tzLabel}</span>
                        <span className="text-xs opacity-70">{localTime}</span>
                        <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                          {count}
                        </Badge>
                      </button>
                    );
                  })}
                  
                  {/* Unknown timezone button */}
                  {(timezoneCounts.unknown?.count || 0) > 0 && (
                    <button
                      onClick={() => handleTimezoneToggle("unknown")}
                      className={cn(
                        "px-3 py-1.5 text-sm rounded-lg border transition-all flex items-center gap-2",
                        selectedTimezones.includes("unknown") && !selectedTimezones.includes("all")
                          ? "bg-primary text-primary-foreground border-primary"
                          : selectedTimezones.includes("all")
                          ? "bg-muted/70 border-muted-foreground/20"
                          : "bg-muted/50 hover:bg-muted border-transparent"
                      )}
                    >
                      <span className="h-2 w-2 rounded-full shrink-0 bg-muted-foreground/50" />
                      <span>Unknown</span>
                      <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                        {timezoneCounts.unknown?.count || 0}
                      </Badge>
                    </button>
                  )}
                </div>
                
                {/* Business hours legend */}
                <div className="flex items-center gap-4 text-xs text-muted-foreground pt-1">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    <span>Good time (9am-5pm)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-amber-500" />
                    <span>Borderline (8-9am, 5-6pm)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-red-500" />
                    <span>Outside hours</span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Session Preview & Start */}
          <Card className={cn(
            "transition-all",
            contactsReadyToCall > 0 
              ? "border-primary/50 bg-primary/5" 
              : "border-amber-500/50 bg-amber-500/5"
          )}>
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  {contactsReadyToCall > 0 ? (
                    <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
                      <Users className="h-6 w-6 text-primary" />
                    </div>
                  ) : (
                    <div className="h-12 w-12 rounded-full bg-amber-500/10 flex items-center justify-center">
                      <AlertCircle className="h-6 w-6 text-amber-500" />
                    </div>
                  )}
                  <div>
                    <p className="text-2xl font-bold">
                      {contactsReadyToCall} {filterMode === "real_money_getters" ? "ready now" : "contacts"}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {contactsReadyToCall > 0 
                        ? "Ready to call with your current filters"
                        : "No contacts match your filters. Adjust your selection."}
                    </p>
                  </div>
                </div>

                <Button 
                  size="lg" 
                  onClick={handleStartSession}
                  disabled={contactsReadyToCall === 0}
                  className="h-12 px-8 text-base gap-2"
                >
                  Start Session
                  <ArrowRight className="h-5 w-5" />
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Quick Tips */}
          <div className="mt-6 text-center">
            <p className="text-xs text-muted-foreground">
              Tip: Use keyboard shortcuts during calls — press <kbd className="px-1.5 py-0.5 bg-muted rounded text-[10px] font-mono">?</kbd> to see all shortcuts
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Active Dialer - 3-Column Layout
  return (
    <>
      <div className="h-full flex flex-col bg-background">
        {/* Top Bar: Call Controls */}
        <div className="relative">
          <CallControlsHeader onShowShortcuts={() => setShowHelp(true)} />
          {/* Autosave indicator */}
          {isSaving && (
            <div className="absolute top-2 right-14 flex items-center">
              <Badge variant="secondary" className="text-[10px] gap-1">
                <Save className="h-3 w-3 animate-pulse" />
                Saving...
              </Badge>
            </div>
          )}
        </div>

        {/* Mobile tab bar — switches between the 3 panels on phones */}
        <div className="lg:hidden flex border-b bg-card shrink-0">
          {([
            { key: "queue", label: "Queue" },
            { key: "contact", label: "Contact" },
            { key: "notes", label: "Notes" },
          ] as const).map((t) => (
            <button
              key={t.key}
              onClick={() => setMobilePanel(t.key)}
              className={cn(
                "flex-1 py-2.5 text-sm font-medium border-b-2 transition-colors",
                mobilePanel === t.key
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Main Content: 3-Column Layout (single tabbed panel on phones) */}
        <div className="flex-1 flex min-h-0">
          {/* Column 1: Call Queue (keep same width) */}
          <div
            className={cn(
              "border-r bg-card/30 flex-col shrink-0 min-h-0 w-full lg:w-64",
              mobilePanel === "queue" ? "flex" : "hidden lg:flex"
            )}
          >
            <CallQueue companiesById={companiesById} />
          </div>

          {/* Column 2: Contact + Company Info (flex grow) */}
          <div
            className={cn(
              "border-r flex-col min-w-0 flex-1 min-h-0",
              mobilePanel === "contact" ? "flex" : "hidden lg:flex"
            )}
          >
            {currentContact ? (
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {/* Set a follow-up on this contact anytime — no need to log a call first */}
                  <FollowUpControl
                    contactId={currentContact.id}
                    currentFollowUp={liveCurrentContact?.next_follow_up ?? currentContact.next_follow_up}
                    size="sm"
                  />
                  <RemoveFollowUpButton
                    contactId={currentContact.id}
                    currentFollowUp={liveCurrentContact?.next_follow_up ?? currentContact.next_follow_up}
                    size="sm"
                    onRemoved={() => {
                      if (filterMode === "follow_ups_due") {
                        pruneQueue((c) => c.id === currentContact.id);
                      }
                    }}
                  />
                  {filterMode === "missed_meetings" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-muted-foreground"
                      disabled={dismissMissed.isPending}
                      onClick={async () => {
                        const id = currentContact.id;
                        try {
                          await dismissMissed.mutateAsync(id);
                          pruneQueue((c) => c.id === id);
                          toast.success("Removed from Missed Meetings");
                        } catch (e: any) {
                          toast.error(e.message || "Failed to remove");
                        }
                      }}
                    >
                      <X className="mr-2 h-4 w-4" />
                      Remove from Missed Meetings
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-amber-600 border-amber-500/40 hover:bg-amber-500/10"
                      disabled={addMissed.isPending}
                      onClick={async () => {
                        try {
                          await addMissed.mutateAsync({
                            contactId: currentContact.id,
                            userId,
                          });
                          toast.success("Added to Missed Meetings");
                        } catch (e: any) {
                          toast.error(e.message || "Failed to add");
                        }
                      }}
                    >
                      <AlertTriangle className="mr-2 h-4 w-4" />
                      Add to Missed Meetings
                    </Button>
                  )}
                </div>
                <ContactPanelCompact />
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center">
                <p className="text-muted-foreground">No contact selected</p>
              </div>
            )}
          </div>

          {/* Drag handle to resize the notes column (desktop only) */}
          <div
            onMouseDown={startNotesResize}
            className="hidden lg:block w-1 shrink-0 cursor-col-resize bg-border hover:bg-primary/50 transition-colors"
            title="Drag to resize notes"
          />

          {/* Column 3: Notes + Tasks (full width on mobile, resizable on desktop) */}
          <div
            className={cn(
              "flex-col shrink-0 bg-card/30 min-h-0 w-full lg:w-[var(--notes-w)]",
              mobilePanel === "notes" ? "flex" : "hidden lg:flex"
            )}
            style={{ ["--notes-w" as any]: `${notesWidth}px` }}
          >
            {currentContact ? (
              <NotesAndTasks
                key={currentContact.id}
                contact={currentContact}
                colleagues={(colleagues as Contact[]) || []}
                userId={userId}
                notes={timestampedNotes}
                elapsedSeconds={callDuration}
                isCallActive={isCallActive}
                onAddNote={addTimestampedNote}
                onUpdateNote={updateTimestampedNote}
                onDeleteNote={deleteTimestampedNote}
              />
            ) : (
              <div className="flex-1 flex items-center justify-center">
                <p className="text-muted-foreground text-sm">Select a contact</p>
              </div>
            )}
          </div>
        </div>
      </div>
      
      {/* Keyboard shortcuts help modal */}
      <ShortcutsHelp open={showHelp} onClose={() => setShowHelp(false)} />
      
      {/* Bloat fix dialog */}
      <BloatFixDialog 
        open={showBloatDialog} 
        onOpenChange={setShowBloatDialog}
        bloatStatus={bloatStatus}
        onSuccess={refreshBloatStatus}
      />
    </>
  );
}

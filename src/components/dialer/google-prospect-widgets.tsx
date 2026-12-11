"use client";

import { useQuery } from "@tanstack/react-query";
import { Star, MessageSquare, MapPin, Globe, ExternalLink } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useAuthId } from "@/hooks/use-auth";
import { parseGoogleProspectDetails, safeWebUrl } from "@/lib/google-prospect-details";

export function GoogleProspectWidgets({ contactId, website, placeId, name }: {
  contactId: string; website?: string | null; placeId?: string; name: string;
}) {
  const userId = useAuthId();
  const { data, isPending, error } = useQuery({
    queryKey: ["notes", "google-prospect-details", userId, contactId],
    enabled: !!userId && !!contactId,
    queryFn: async () => {
      const { data, error } = await createClient().from("notes").select("content")
        .eq("user_id", userId!).eq("contact_id", contactId)
        .like("content", "REAL MONEY GETTERS | Google Maps via Outscraper%")
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      return parseGoogleProspectDetails(data?.content ?? "");
    },
  });
  const googleUrl = data?.googleUrl ?? (placeId ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}&query_place_id=${encodeURIComponent(placeId)}` : null);
  const websiteUrl = safeWebUrl(website);
  const caption = error ? "Could not load saved data" : data?.checked ? `Google · saved ${data.checked}` : "Google · saved data";
  const tile = "flex items-center gap-3 p-3 rounded-xl border min-w-0";
  const icon = "h-10 w-10 rounded-full flex items-center justify-center shrink-0 bg-emerald-500/10 text-emerald-600";
  return <>
    <div className={tile}>
      <div className={icon}><MessageSquare className="h-5 w-5" /></div>
      <div className="min-w-0"><p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">Google reviews</p>
        <p className="font-semibold">{isPending ? "Loading…" : data?.reviews ?? "Unavailable"}</p>
        <p className="text-[10px] text-muted-foreground">{caption}</p></div>
    </div>
    <div className={tile}>
      <div className={icon}><Star className="h-5 w-5" /></div>
      <div className="min-w-0"><p className="text-[10px] uppercase tracking-wide text-muted-foreground font-medium">Google rating</p>
        <p className="font-semibold">{isPending ? "Loading…" : data?.rating != null ? `${data.rating} / 5` : data?.reviews === 0 ? "Not rated yet" : "Unavailable"}</p>
        <p className="text-[10px] text-muted-foreground">{caption}</p></div>
    </div>
    {googleUrl && <a href={googleUrl} target="_blank" rel="noopener noreferrer" className={`${tile} hover:bg-muted/50 hover:border-primary/30`}>
      <div className={icon}><MapPin className="h-5 w-5" /></div>
      <div className="flex-1 min-w-0"><p className="text-[10px] uppercase text-muted-foreground">Google listing</p><p className="font-semibold">Open Google Maps</p></div><ExternalLink className="h-4 w-4 shrink-0" />
    </a>}
    {websiteUrl && <a href={websiteUrl} target="_blank" rel="noopener noreferrer" className={`${tile} hover:bg-muted/50 hover:border-primary/30`}>
      <div className={icon}><Globe className="h-5 w-5" /></div>
      <div className="flex-1 min-w-0"><p className="text-[10px] uppercase text-muted-foreground">Website</p><p className="font-semibold">Open website</p></div><ExternalLink className="h-4 w-4 shrink-0" />
    </a>}
  </>;
}

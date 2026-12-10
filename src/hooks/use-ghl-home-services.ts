"use client";

import { useQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { useAuthId } from "@/hooks/use-auth";
import { GHL_HOME_SERVICES_TAG, loadAllGhlContacts } from "@/lib/ghl-home-services";
import type { Contact } from "@/types/database";

export function useGhlHomeServices(tag = GHL_HOME_SERVICES_TAG) {
  const supabase = createClient();
  const userId = useAuthId();
  return useQuery<Contact[]>({
    queryKey: ["contacts", "ghl-home-services", tag, userId], enabled: !!userId,
    queryFn: () => loadAllGhlContacts<Contact>(async (from, to) => {
      const { data, error } = await supabase.from("contacts").select("*")
        .eq("user_id", userId!).contains("tags", [tag])
        .order("id").range(from, to);
      if (error) throw error;
      return (data as Contact[]) ?? [];
    }),
  });
}

export function useGhlCompanyPauses() {
  const supabase = createClient();
  const userId = useAuthId();
  return useQuery<{ id: string }[]>({
    queryKey: ["companies", "ghl-pauses", userId], enabled: !!userId,
    queryFn: () => loadAllGhlContacts<{ id: string }>(async (from, to) => {
      const { data, error } = await supabase.from("companies").select("id")
        .eq("user_id", userId!)
        .or("dialer_paused_until.not.is.null,dialer_pause_reason_code.not.is.null")
        .order("id").range(from, to);
      if (error) throw error;
      return data ?? [];
    }),
  });
}

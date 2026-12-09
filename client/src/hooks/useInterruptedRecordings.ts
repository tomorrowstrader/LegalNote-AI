import { useQuery } from "@tanstack/react-query";
import { afterFirstRescue, listInterruptedRecordings, type InterruptedRecording } from "@/lib/recordingRescue";

export const INTERRUPTED_RECORDINGS_KEY = ["interrupted-recordings"] as const;

/** Interrupted recordings still waiting for the solicitor after the quiet pass. */
export function useInterruptedRecordings(enabled = true) {
  return useQuery<InterruptedRecording[]>({
    queryKey: INTERRUPTED_RECORDINGS_KEY,
    queryFn: async () => {
      await afterFirstRescue();
      return listInterruptedRecordings();
    },
    enabled,
    staleTime: 60_000,
  });
}

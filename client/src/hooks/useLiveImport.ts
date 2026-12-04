import { useQuery } from "@tanstack/react-query";

/**
 * The live meeting's status, shared: the strip, its consent card and the widget all read
 * one request every few seconds instead of each polling on its own.
 */
export function useLiveImport<T>(importId: string | null | undefined, enabled = true) {
  return useQuery<T>({
    queryKey: ["/api/recall/import", importId],
    enabled: !!importId && enabled,
    refetchInterval: 4000,
    refetchIntervalInBackground: true,
    retry: false,
    staleTime: 2000,
  });
}

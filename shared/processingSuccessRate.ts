/**
 * Admin dashboard success rate: successful cases as a share of cases that
 * finished processing (succeeded or failed). Cases still recording, processing
 * or never used are neither, so they don't count against the rate.
 */
export function processingSuccessRate(successful: number, failed: number): number {
  const finished = successful + failed;
  return finished > 0 ? (successful / finished) * 100 : 0;
}

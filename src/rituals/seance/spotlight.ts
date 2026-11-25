/**
 * Which seat holds the phone spotlight. The spotlight is never blank: the speaker wins, else whoever spoke last (if
 * still seated), else the first seat. A seat that is only `thinking` does not take the light, so the figure on screen
 * stays put until the new speaker actually has a voice.
 */
export function pickSpotlight(seats: readonly { id: string; speaking: boolean }[], lastSpokeId: string | null): string | null {
  const speaking = seats.find((s) => s.speaking)
  if (speaking) return speaking.id
  if (lastSpokeId !== null && seats.some((s) => s.id === lastSpokeId)) return lastSpokeId
  return seats[0]?.id ?? null
}
